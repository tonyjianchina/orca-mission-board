import json
from unittest.mock import patch
from fixtures import Fixture, fixture, BINDINGS
from discover import Build, Incompatible, sha
from control import Control, Token, exchange
from preflight import generate, GENERATOR
from restore import audit, action


class Crash(Exception):
    pass


def fail_at(phase):
    def hook(name):
        if name==phase:
            raise Crash()
    return hook


class C1(Fixture):
    def test_once(self):
        self.assertEqual(self.install(),'verified')
        with self.assertRaises(Incompatible):
            self.token.consume()
        self.assertTrue(audit(self.ctrl)['active'])
        self.assertEqual(self.ctrl.consent()['lastRevokedGeneration'],0)
        self.assertNotEqual(self.ctrl.consent()['scope'],'auto-heal-mac')

    def test_revoke_failed_revert_regrant(self):
        self.install()
        with self.assertRaises(Incompatible):
            action(self.ctrl,'revoke-revert','old-hash')
        c=Control(self.app,self.ctrl.root,probe=self.ctrl.probe)
        self.assertEqual(c.consent()['lastRevokedGeneration'],1)
        b=Build(self.app)
        with c.lock():
            self.assertEqual(c.grant(b)['lastRevokedGeneration'],1)
            self.assertFalse(c.active(b))
            self.assertFalse(c.event(b,c.read('ledger')['activeInstall']['installEventId'],True))
        self.assertFalse(audit(c)['active'])
        self.assertEqual(action(c,'revert',b.hash)['state'],'factory')
        self.assertEqual(c.read('transaction')['authorizedCommit']['consentGeneration'],2)

    def test_revoked_old_commit(self):
        with self.assertRaises(Crash):
            self.install(fail_at('swapped'))
        with self.ctrl.lock():
            self.ctrl.revoke()
            self.assertEqual(self.ctrl.recover(),'rolled-back')
            self.ctrl.grant(Build(self.app))
        self.assertFalse(audit(self.ctrl)['active'])

    def sequence(self,last):
        c=self.ctrl
        with c.lock():
            c.grant(self.b)
            self.plugin.update(pluginVersion='1.5.3',installedAt=20,pluginContentHash='new')
            self.assertFalse(c.coordinate(self.b))
            self.assertEqual(c.consent()['pluginVersion'],'1.5.3')
            self.plugin.update(last)
            self.assertFalse(c.coordinate(self.b))
            self.assertTrue(c.consent()['pausedReason'])
            self.assertFalse(c.coordinate(self.b))

    def test_reinstall(self):
        self.sequence(dict(installedAt=30))

    def test_downgrade(self):
        self.sequence(dict(pluginVersion='1.5.2'))

    def test_unknown_continuity(self):
        self.sequence(dict(sourceOrigin=None))

    def test_policy(self):
        for field in ('capabilityHash','machineId','sourceKind','pluginKey','publisher','policyVersion'):
            with self.ctrl.lock():
                self.ctrl.grant(self.b)
                with patch.dict(self.plugin,{field:'changed'}):
                    self.assertFalse(self.ctrl.coordinate(self.b))
                    self.assertTrue(self.ctrl.consent()['pausedReason'])

    def test_no_baseline(self):
        with self.ctrl.lock():
            for key in ('baselineBuild','lastAppliedBuild'):
                c=self.ctrl.grant(self.b)
                c[key]=None
                self.ctrl.save('consent',c)
                self.assertFalse(self.ctrl.coordinate(self.b))
                self.assertTrue(self.ctrl.consent()['pausedReason'])

    def test_high_water(self):
        c=self.ctrl
        with c.lock():
            b=fixture(self.app,'1.4.326')
            c.grant(b)
        # Synthetic older build also includes the companion file.
        self.b=fixture(self.app,'1.4.324')
        self.data,self.gen=generate(self.b,dict(BINDINGS,open=BINDINGS['open'].replace('327','324')))
        self.install()
        self.assertEqual(c.consent()['lastAppliedBuild'],b.build())
        with c.lock():
            self.assertFalse(c.coordinate(fixture(self.app,'1.4.326')))
            self.assertFalse(c.coordinate(fixture(self.app,'1.4.326',lambda s:s+' ')))

    def test_profile_or_disabled_pauses_on_startup(self):
        with self.ctrl.lock():
            self.ctrl.grant(self.b)
            with patch.object(self.ctrl,'probe',side_effect=Incompatible('profile conflict')):
                self.assertFalse(self.ctrl.coordinate(self.b))
                self.assertTrue(self.ctrl.consent()['pausedReason'])
            self.ctrl.grant(self.b)
            (self.ctrl.root/'disabled-v2').touch()
            self.assertFalse(self.ctrl.coordinate(self.b))
            self.assertTrue(self.ctrl.consent()['pausedReason'])

    def test_inflight_revoke(self):
        def check(b,_):
            with self.ctrl.lock():
                self.ctrl.revoke()
            return self.data,dict(bridgeGen=self.gen)
        with patch('restore.qualified',return_value=True), self.assertRaisesRegex(Incompatible,'writeToken'):
            action(self.ctrl,'enable',self.b.hash,dict(confirm=True),check=check)
        self.assertEqual(self.b.target.read_bytes(),self.b.raw)

    def test_missing_history_blocks_usage_but_permits_explicit_restore(self):
        self.install()
        with self.ctrl.lock():
            c=self.ctrl.consent()
            del c['lastRevokedGeneration']
            self.ctrl.save('consent',c)
        self.assertFalse(audit(self.ctrl)['active'])
        self.assertEqual(action(self.ctrl,'revert')['state'],'factory')

    def test_consumed_once(self):
        self.install()
        b=Build(self.app)
        with self.ctrl.lock():
            key=self.ctrl.active(b)['installEventId']
            self.assertTrue(self.ctrl.event(b,key,False))
            self.assertFalse(self.ctrl.event(b,key,False))
            self.assertTrue(self.ctrl.event(b,key,True))
            self.assertTrue(self.ctrl.active(b)['firstLaunchConfirmed'])


class C2(Fixture):
    def interrupted(self,phase):
        with self.assertRaises(Crash):
            self.install(fail_at(phase))
        t=self.ctrl.read('transaction')
        self.stage=self.b.target.with_name(t['stagedName'])
        self.rb=self.b.target.with_name(t['rollbackStagedName'])
        return t

    def twice(self,expected):
        with self.ctrl.lock():
            self.assertEqual(self.ctrl.recover(),expected)
            tx=self.ctrl.read('transaction')
            ledger=self.ctrl.read('ledger')
            target=self.b.target.read_bytes()
            self.assertEqual(self.ctrl.recover(),expected)
            self.assertEqual(self.ctrl.read('transaction'),tx)
            self.assertEqual(self.ctrl.read('ledger'),ledger)
            self.assertEqual(self.b.target.read_bytes(),target)
            self.assertEqual((self.ctrl.root/'backups'/tx['txId']).read_bytes(),self.b.raw)
            self.assertLessEqual(len(ledger.get('records',{})),1)

    def test_prepared_before(self):
        self.interrupted('prepared')
        self.twice('rolled-back')
        self.assertFalse(self.stage.exists())

    def test_prepared_after(self):
        self.interrupted('exchange')
        self.twice('verified')
        self.assertTrue(audit(self.ctrl)['active'])

    def test_prepared_other(self):
        self.interrupted('prepared')
        self.b.target.write_bytes(b'other')
        self.twice('conflict-manual-recovery')

    def test_swapped_before(self):
        self.interrupted('swapped')
        self.rb.write_bytes(self.b.raw)
        exchange(self.rb,self.b.target)
        self.twice('rolled-back')

    def test_swapped_after(self):
        self.interrupted('swapped')
        self.twice('verified')

    def test_swapped_other(self):
        self.interrupted('swapped')
        self.b.target.write_bytes(b'other')
        self.twice('conflict-manual-recovery')

    def test_pending_revoke_revert(self):
        original=self.interrupted('exchange')
        for mode in ('revoke-revert','remove','enable','revert','badges-install','badges-remove'):
            with self.assertRaisesRegex(Incompatible,'pending-recovery'):
                action(self.ctrl,mode)
            self.assertEqual(self.ctrl.read('transaction'),original)
        self.assertEqual(self.ctrl.consent()['lastRevokedGeneration'],2)
        self.twice('rolled-back')

    def test_missing_evidence(self):
        self.interrupted('exchange')
        self.stage.unlink()
        self.twice('conflict-manual-recovery')
        self.assertEqual(self.b.target.read_bytes(),self.data)

    def test_bad_evidence(self):
        self.interrupted('swapped')
        self.stage.write_bytes(b'external')
        self.twice('conflict-manual-recovery')
        self.assertEqual(self.stage.read_bytes(),b'external')

    def rollback(self):
        self.interrupted('swapped')
        with self.ctrl.lock():
            self.ctrl.revoke()
            with self.assertRaises(Crash):
                self.ctrl.recover(fail_at('rollback'))

    def test_rollback_crash(self):
        self.rollback()
        with patch('control.exchange',side_effect=AssertionError):
            self.twice('rolled-back')

    def test_rollback_bad(self):
        self.rollback()
        self.rb.write_bytes(b'wrong')
        self.twice('conflict-manual-recovery')

    def test_rollback_missing(self):
        self.rollback()
        self.rb.unlink()
        self.twice('conflict-manual-recovery')

    def test_ledger_before_baseline(self):
        with self.ctrl.lock():
            self.ctrl.grant(fixture(self.app,'1.4.326'))
        self.b=fixture(self.app)
        t=self.interrupted('ledger')
        self.twice('verified')
        self.assertEqual(self.ctrl.consent()['lastAppliedTxId'],t['txId'])
        self.assertEqual(list(self.ctrl.read('ledger')['records']),[t['txId']])

    def test_before_terminal(self):
        self.interrupted('baseline')
        self.twice('verified')

    def test_revert_after(self):
        self.install()
        b=Build(self.app)
        with self.ctrl.lock():
            token=Token(b,'revert',b.base,0,GENERATOR)
            with self.assertRaises(Crash):
                self.ctrl.commit(b,'revert',b.base,token,GENERATOR,hook=fail_at('swapped'))
            self.assertEqual(self.ctrl.recover(),'verified')
            self.assertEqual(self.ctrl.recover(),'verified')
        self.assertEqual(b.target.read_bytes(),b.base)
        self.assertFalse(self.ctrl.active(Build(self.app)))

    def test_race_after_last_check(self):
        def compete(stage,target):
            target.write_bytes(b'external change')
            exchange(stage,target)
        with patch('control.exchange',side_effect=compete):
            self.assertEqual(self.install(),'conflict-manual-recovery')
        t=self.ctrl.read('transaction')
        self.assertEqual(self.b.target.with_name(t['stagedName']).read_bytes(),b'external change')
        self.twice('conflict-manual-recovery')
        self.assertEqual(self.b.target.read_bytes(),self.data)

    def test_missing_backup_or_target(self):
        self.interrupted('exchange')
        self.b.target.unlink()
        with self.ctrl.lock():
            self.assertEqual(self.ctrl.recover(),'conflict-manual-recovery')
            self.assertFalse(self.b.target.exists())

    def test_forward_receipt_suffices(self):
        self.interrupted('swapped')
        self.stage.unlink()
        self.twice('verified')
