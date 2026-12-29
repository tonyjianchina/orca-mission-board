"""Run with python3 -B rail/test_restore.py. Only writes temporary fixtures."""
from pathlib import Path
import os
import plistlib
import shutil
import tempfile
import unittest
from unittest.mock import patch as override

import restore as patch


class RailTest(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        version,source,_,raw,context,base,patched = patch.locate(patch.APP)
        cls.version = version
        cls.source = source
        cls.original = base
        cls.patched = patched
        cls.status = context[-1][0]

    def setUp(self):
        root = Path(__file__).resolve().parents[1]/'.orca'
        root.mkdir(exist_ok=True)
        temp = tempfile.TemporaryDirectory(dir=root)
        self.addCleanup(temp.cleanup)
        self.app = Path(temp.name)/'Orca.app'
        self.backups = Path(temp.name)/'backups'
        self.renderer = self.app/'Contents/Resources/app.asar.unpacked/out/renderer'
        self.assets = self.renderer/'assets'
        self.assets.mkdir(parents=True)
        self.target = self.assets/self.source.name
        self.target.write_bytes(self.original)
        if self.version=='1.4.324':
            for name in (patch.BADGE_FILE_324,patch.WORKTREE_FILE_324):
                shutil.copy2(self.source.with_name(name),self.assets/name)
        if self.version=='1.4.326':
            for name in patch.NAV_MODULES_326:
                shutil.copy2(self.source.with_name(name),self.assets/name)
        shutil.copy2(self.status,self.assets/self.status.name)
        shutil.copy2(self.source.parents[1]/'index.html', self.renderer/'index.html')
        shutil.copy2(self.source.parents[4]/'app.asar', self.app/'Contents/Resources/app.asar')
        framework=Path('Contents/Frameworks/Electron Framework.framework/Resources/Info.plist')
        (self.app/framework).parent.mkdir(parents=True)
        shutil.copy2(patch.APP/framework,self.app/framework)
        self.version_fixture(self.version)

    def version_fixture(self, version):
        (self.app/'Contents/Info.plist').write_bytes(plistlib.dumps({
            'CFBundleIdentifier':'com.stablyai.orca','CFBundleShortVersionString':version
        }))

    def apply(self,mode='install',hook=None):
        return patch.restore(self.app,self.backups,mode,hook)

    def test_navigation_upgrade_326(self):
        if self.version!='1.4.326':
            self.skipTest('1.4.326 only')
        previous = patch.plan(self.original.decode(),allow_reads=False)[1].encode()
        self.assertIn(patch.sha(previous),patch.LEGACY_RAIL)
        self.target.write_bytes(previous)
        info = patch.panel_action('audit',None,self.app,self.backups)
        self.assertEqual(info['state'],'available')
        changed = patch.panel_action('enable',info['hash'],self.app,self.backups)
        self.assertEqual(self.target.read_bytes(),self.patched)
        self.assertIn(b'async function navigateBoardTask(',self.patched)
        self.assertNotIn(b'async function syncBoardReads(',self.patched)
        patch.panel_action('revert',changed['hash'],self.app,self.backups)
        self.assertEqual(self.target.read_bytes(),self.original)
        dep = self.assets/patch.NAV_MODULES_326[2]
        dep.write_bytes(dep.read_bytes()+b' ')
        with self.assertRaises(patch.Incompatible):
            patch.panel_action('audit',None,self.app,self.backups)

    def test_panel_consent(self):
        def run(mode,expected=None):
            return patch.panel_action(mode,expected,self.app,self.backups)
        info = run('audit')
        self.assertEqual(info['state'],'available')
        for stale in (None,'0'*64):
            with self.assertRaises(patch.Incompatible):
                run('enable',stale)
        self.assertEqual(self.target.read_bytes(),self.original)
        self.assertFalse(self.backups.exists())
        active = run('enable',info['hash'])
        self.assertEqual(active['state'],'present')
        self.assertEqual(self.target.read_bytes(),self.patched)
        self.assertEqual(next(self.backups.rglob(self.target.name)).read_bytes(),self.original)
        with self.assertRaises(patch.Incompatible):
            run('revert',info['hash'])
        self.assertEqual(run('revert',active['hash']),info)
        self.assertEqual(self.target.read_bytes(),self.original)
        self.assertEqual(run('audit'),info)
        self.version_fixture('1.4.999')
        with self.assertRaises(patch.Incompatible):
            run('enable',info['hash'])

    def test_startup_without_homebrew(self):
        # Simulate the Air's /usr/local/bin/node even when the test host has
        # only Homebrew. Run the real Node probe, syntax check and fixture swap.
        local = self.app.parent/'usr/local/bin/node'
        local.parent.mkdir(parents=True)
        local.symlink_to(patch.NODE)
        def lookup(name, *, path):
            self.assertEqual(name,'node')
            return str(local) if path=='/usr/local/bin' else None
        with override.dict(os.environ,PATH='/usr/bin:/bin'), override.object(shutil,'which',lookup):
            node = patch.find_node()
            self.assertEqual(node,str(local))
            with override.object(patch,'NODE',node):
                self.assertEqual(self.apply('startup')['state'],'installed')
                self.assertEqual(self.apply('startup')['state'],'present')
                self.assertEqual(self.apply('remove')['state'],'removed')
                self.assertEqual(self.target.read_bytes(),self.original)

    def test_missing_node_stops_before_write(self):
        with override.dict(os.environ,PATH=':.:bin'), override.object(shutil,'which',return_value=None) as lookup:
            self.assertIsNone(patch.find_node())
            self.assertTrue(all(os.path.isabs(call.kwargs['path']) for call in lookup.call_args_list))
        with override.object(patch,'NODE',None), self.assertRaisesRegex(patch.Incompatible,'Node.js'):
            self.apply('startup')
        self.assertFalse(self.backups.exists())
        self.assertEqual(self.target.read_bytes(),self.original)

    def badge_fixture(self):
        if self.version=='1.4.324':
            filename,self.badge_release = patch.BADGE_FILE_324,patch.BADGE_RELEASE_324
        elif self.version=='1.4.323':
            filename,self.badge_release = patch.BADGE_FILE,patch.BADGE_RELEASE
        else:
            self.skipTest('当前 Orca 暂无角标适配版本')
        target = self.assets/filename
        original,candidate = patch.badge_plan(self.source.with_name(filename).read_text(),self.badge_release)
        target.write_bytes(original.encode())
        return target,original.encode(),candidate.encode()

    def test_badges_explicit_trial_and_independent_rollback(self):
        target,original,candidate = self.badge_fixture()
        self.assertEqual(len(original),len(candidate))
        self.assertEqual(patch.release_key(patch.locate_badges(self.app)),self.badge_release)
        self.assertEqual(self.apply()['state'],'installed')
        self.assertEqual(self.apply('startup')['state'],'present')
        self.assertEqual(self.apply('badges-check')['state'],'review-required')
        self.assertEqual(target.read_bytes(),original)
        with override.object(patch,'home_air',return_value=False):
            with self.assertRaises(patch.Incompatible):
                self.apply('badges-trial')
        with override.object(patch,'home_air',return_value=True):
            first = self.apply('badges-trial')
            self.assertEqual(first['state'],'installed')
            self.assertEqual((Path(first['backup'])/target.name).read_bytes(),original)
            inode = target.stat().st_ino
            self.assertEqual(self.apply('badges-trial')['state'],'present')
            self.assertEqual(target.stat().st_ino,inode)
        self.assertEqual(self.apply('badges-check')['state'],'present')
        self.assertEqual(self.apply('startup')['state'],'present')
        self.assertEqual(target.read_bytes(),candidate)
        self.assertEqual(self.apply('badges-remove')['state'],'removed')
        self.assertEqual(target.read_bytes(),original)
        self.assertEqual(self.target.read_bytes(),self.patched)
        self.assertEqual(self.apply('startup')['state'],'present')
        self.assertEqual(target.read_bytes(),original)
        self.assertFalse((self.backups/'disabled-v2').exists())
        with override.object(patch,'matches_mac',return_value=False):
            with self.assertRaises(patch.Incompatible):
                patch.require_live_action(self.badge_release,'badges-install')
        with override.object(patch,'matches_mac',return_value=True) as identity:
            os.environ['BOARD_INSTALL_MODEL']='TestModel'
            os.environ['BOARD_INSTALL_HOST']='test-host'
            try:
                patch.require_live_action(self.badge_release,'badges-install')
            finally:
                del os.environ['BOARD_INSTALL_MODEL'], os.environ['BOARD_INSTALL_HOST']
            identity.assert_called_once_with('TestModel','test-host')
        with self.assertRaises(patch.Incompatible):
            patch.require_live_action(self.badge_release,'startup')

    def test_badges_keep_air_variant_and_respect_disable(self):
        target,original,candidate = self.badge_fixture()
        self.target.write_bytes(self.original.replace(b'preferProjectGrouping:!1',b'preferProjectGrouping:!0'))
        self.assertEqual(self.apply()['state'],'installed')
        with override.object(patch,'home_air',return_value=True):
            self.assertEqual(self.apply('badges-trial')['state'],'installed')
            self.assertEqual(target.read_bytes(),candidate)
            expected = patch.AIR_TRIAL if self.version=='1.4.323' else patch.BADGE_RAIL_324
            self.assertEqual(patch.sha(self.target.read_bytes()),expected[-1])
            (self.backups/'disabled-v2').touch()
            self.assertEqual(self.apply('badges-remove')['state'],'removed')
            self.assertEqual(self.apply('badges-trial')['state'],'disabled')
        self.assertEqual(target.read_bytes(),original)

    def test_badges_refuse_changed_module_and_archive(self):
        target,original,candidate = self.badge_fixture()
        for raw in (original+b' ',candidate[:-1],original.replace(b'needsYou?.counts',b'needsYou?.totals'),
                    candidate.replace(b'boardCount',b'boardOther')):
            self.assertNotEqual(raw,original)
            self.assertNotEqual(raw,candidate)
            target.write_bytes(raw)
            with self.assertRaises(patch.Incompatible):
                self.apply('badges-install')
            self.assertEqual(target.read_bytes(),raw)
        target.write_bytes(original)
        archive = self.app/'Contents/Resources/app.asar'
        with archive.open('ab') as handle:
            handle.write(b' ')
        with self.assertRaises(patch.Incompatible):
            self.apply('badges-install')
        self.assertFalse(list(self.backups.rglob('change.json')))
        self.assertEqual(target.read_bytes(),original)

    def test_badges_coexist_with_native_read_upgrade_and_independent_removal(self):
        if self.version!='1.4.324':
            self.skipTest('此版本没有原生已读同步')
        target,original,candidate = self.badge_fixture()
        self.target.write_bytes(patch.plan(self.original.decode(),allow_reads=False)[1].encode())
        self.assertEqual(self.apply('badges-install')['state'],'installed')
        self.assertEqual(self.apply()['state'],'installed')
        self.assertIn(b'syncBoardReads',self.target.read_bytes())
        self.assertEqual(self.apply('badges-check')['state'],'present')
        self.assertEqual(self.apply('remove')['state'],'removed')
        self.assertEqual(target.read_bytes(),candidate)
        self.assertEqual(self.apply('badges-remove')['state'],'removed')
        self.assertEqual(self.target.read_bytes(),self.original)
        self.assertEqual(target.read_bytes(),original)

    def test_badges_rollback_on_interrupted_install_or_concurrent_rail_change(self):
        target,original,candidate = self.badge_fixture()
        def fail(stage,file):
            if stage=='after':
                self.assertEqual(file.read_bytes(),candidate)
                raise RuntimeError('interrupted')
        with self.assertRaises(RuntimeError):
            self.apply('badges-install',fail)
        self.assertEqual(target.read_bytes(),original)
        def change(stage,file):
            if stage=='before':
                self.target.write_bytes(self.patched)
        with self.assertRaises(patch.Incompatible):
            self.apply('badges-install',change)
        self.assertEqual(target.read_bytes(),original)
        self.assertEqual(self.target.read_bytes(),self.patched)
        self.assertFalse(list(self.assets.glob('.mission-board-*')))

    def test_install_repeat_and_remove(self):
        first = self.apply()
        self.assertEqual(first['state'],'installed')
        self.assertEqual((Path(first['backup'])/self.target.name).read_bytes(),self.original)
        written = self.target.stat().st_ino
        self.assertEqual(self.apply()['state'],'present')
        self.assertEqual(self.target.stat().st_ino,written)
        self.assertEqual(self.apply('remove')['state'],'removed')
        self.assertEqual(self.target.read_bytes(),self.original)
        self.assertEqual(self.apply()['state'],'disabled')
        self.assertEqual(self.apply('check')['state'],'disabled')
        with self.assertRaises(patch.Incompatible):
            self.apply('enable')

    def test_upgrade_overwrite_and_unregistered_filename(self):
        self.apply()
        self.target.write_bytes(self.original)
        self.assertEqual(self.apply('check')['state'],'review-required')
        self.assertEqual(self.target.read_bytes(),self.original)
        self.assertEqual(self.apply()['state'],'installed')
        self.version_fixture('9.8.7')
        with self.assertRaisesRegex(patch.Incompatible,'版本需重新验证'):
            self.apply()
        self.assertEqual(self.target.read_bytes(),self.patched)
        self.version_fixture(self.version)
        self.target.unlink()
        self.target=self.assets/'Shell-upgraded.js'
        original=self.original.replace(b'pU(',b'newButton(').replace(b'.jsx(pU,',b'.jsx(newButton,')
        self.target.write_bytes(original)
        with self.assertRaises(patch.Incompatible):
            self.apply()
        self.assertEqual(self.target.read_bytes(),original)

    def test_byte_budget_and_reversibility(self):
        self.assertEqual(len(self.original),len(self.patched))
        self.assertEqual(patch.plan(self.patched.decode())[0].encode(),self.original)
        self.assertEqual(patch.dependency_table(self.patched.decode().splitlines()[0]),
                         patch.dependency_table(self.original.decode().splitlines()[0]))
        for preference in (b'preferProjectGrouping:!0', b'preferProjectGrouping:!1'):
            base = self.original.replace(b'preferProjectGrouping:!0',preference).replace(
                b'preferProjectGrouping:!1',preference)
            self.assertEqual(base.count(preference),1)
            self.target.write_bytes(base)
            self.assertEqual(self.apply()['state'],'installed')
            self.assertEqual(self.target.read_bytes().count(preference),1)
            self.assertEqual(patch.plan(self.target.read_text())[0].encode(),base)
        self.target.write_bytes(self.original)
        self.assertEqual(self.apply('check')['state'],'review-required')
        self.apply()
        self.assertEqual(self.apply('check')['state'],'present')

    def test_archive_mismatch_and_oversize(self):
        for data in (self.original+b' ',self.original[:-1],
                     self.original.replace(b'appRail.workspaces',b'appRail.workspacex')):
            self.assertNotEqual(data,self.original)
            self.target.write_bytes(data)
            with self.assertRaises(patch.Incompatible):
                self.apply()
            self.assertEqual(self.target.read_bytes(),data)
        self.assertFalse(list(self.backups.rglob('change.json')))

    def test_missing_archive_and_disabled_startup(self):
        archive=self.app/'Contents/Resources/app.asar'
        archive.unlink()
        with self.assertRaises(FileNotFoundError):
            self.apply('check')
        self.assertFalse(self.backups.exists())
        self.backups.mkdir()
        (self.backups/'disabled').touch()
        self.assertEqual(self.apply('check')['state'],'disabled')
        self.assertEqual(self.apply()['state'],'disabled')
        self.assertEqual(self.target.read_bytes(),self.original)
        self.assertEqual([item.name for item in self.backups.iterdir()],['disabled'])

    def test_upgrade_previous_entry_to_read_sync(self):
        if self.version!='1.4.324':
            self.skipTest('仅 1.4.324 已验证原生已读同步')
        previous = patch.plan(self.original.decode(),allow_reads=False)[1].encode()
        self.target.write_bytes(previous)
        self.assertNotIn(b'syncBoardReads',previous)
        first = self.apply()
        self.assertEqual((Path(first['backup'])/self.target.name).read_bytes(),previous)
        self.assertIn(b'syncBoardReads',self.target.read_bytes())
        self.assertEqual(self.apply()['state'],'present')
        self.assertEqual(self.apply('remove')['state'],'removed')
        self.assertEqual(self.target.read_bytes(),self.original)

    def test_replacement_requires_fresh_proof(self):
        self.version_fixture('1.4.999')
        with override.object(patch, 'verify_upgrade') as verify:
            verify.return_value = None
            self.assertEqual(self.apply('startup')['state'], 'review-required')
            self.assertEqual(self.target.read_bytes(), self.original)
            verify.side_effect = patch.release_key
            self.assertEqual(self.apply('startup')['state'], 'installed')
            self.assertEqual(self.apply('startup')['state'], 'present')
            self.target.write_bytes(self.original)
            self.assertEqual(self.apply('startup')['state'], 'installed')
            self.assertEqual(verify.call_count, 3)
            self.assertEqual(self.apply('remove')['state'], 'removed')
            self.assertEqual(self.target.read_bytes(), self.original)
            self.assertEqual(self.apply('startup')['state'], 'disabled')

    def test_client_swapped_during_verification(self):
        self.version_fixture('1.4.999')
        def replace(record):
            self.version_fixture('1.4.998')
            return patch.release_key(record)

        with override.object(patch, 'verify_upgrade', side_effect=replace):
            with self.assertRaises(patch.Incompatible):
                self.apply('startup')
        self.assertEqual(self.target.read_bytes(), self.original)


    @override.object(patch,'verify_upgrade',return_value=None)
    def test_startup_requires_explicit_acceptance(self,verify):
        with override.object(patch,'APPROVED_RELEASES',frozenset()):
            self.assertEqual(self.apply('startup')['state'],'review-required')
        self.assertEqual(self.target.read_bytes(),self.original)
        self.assertFalse(self.backups.exists())
        key=patch.release_key(patch.locate(self.app))
        with override.object(patch,'APPROVED_RELEASES',frozenset([key])):
            self.assertEqual(self.apply('startup')['state'],'installed')
            self.assertEqual(self.apply('startup')['state'],'present')
            self.target.write_bytes(self.original)
            self.assertEqual(self.apply('startup')['state'],'installed')
            self.apply('remove')
            self.assertEqual(self.apply('startup')['state'],'disabled')
            self.assertEqual(self.target.read_bytes(),self.original)

    def test_disable_during_write(self):
        def disable(stage,target):
            if stage=='before':
                (self.backups/'disabled').touch()
        with self.assertRaisesRegex(patch.Incompatible,'暂停'):
            self.apply(hook=disable)
        self.assertEqual(self.target.read_bytes(),self.original)
        self.assertEqual(self.apply('startup')['state'],'disabled')

    def test_legacy_block_and_accepted_builds(self):
        self.backups.mkdir()
        legacy=self.backups/'disabled'
        legacy.touch()
        self.assertEqual(self.apply('startup')['state'],'disabled')
        (self.backups/'enabled-v2').touch()
        variants = {
            '1.4.323':(patch.AIR_TRIAL,patch.PRO_GROUPED),
            '1.4.324':(patch.BADGE_RAIL_324,patch.BADGE_GROUPED_324),
            '1.4.326':(patch.RAIL_326,patch.GROUPED_326),
        }[self.version]
        for variant,flag in zip(variants,(b'!0',b'!1')):
            value=b'preferProjectGrouping:'+flag
            self.target.write_bytes(self.original.replace(b'preferProjectGrouping:!1',value)
                                    .replace(b'preferProjectGrouping:!0',value))
            key = patch.release_key(patch.locate(self.app))
            self.assertEqual(key, variant)
            with override.object(patch,'verify_upgrade',side_effect=AssertionError('正式安装包没有 QA')):
                self.assertEqual(self.apply('verify')['state'],'verified')
                patch.require_live_action(key,'startup')
                self.assertEqual(self.apply('startup')['state'],'installed')
                self.assertEqual(patch.sha(self.target.read_bytes()),key[-1])
                self.assertEqual(self.apply('startup')['state'],'present')
        self.assertEqual(self.apply('remove')['state'],'removed')
        self.assertEqual(self.apply('startup')['state'],'disabled')
        self.assertTrue(legacy.is_file())

    @override.object(patch,'APPROVED_RELEASES',frozenset())
    def test_air_trial_never_grants_automatic_reinstall(self):
        if self.version != patch.AIR_TRIAL[0]:
            self.skipTest('试装模式仅适用 Orca 1.4.323')
        factory=self.original.replace(b'preferProjectGrouping:!1',b'preferProjectGrouping:!0')
        self.target.write_bytes(factory)
        with override.object(patch,'home_air',return_value=False):
            with self.assertRaises(patch.Incompatible):
                self.apply('trial')
            self.assertEqual(self.target.read_bytes(),factory)
        with override.object(patch,'home_air',return_value=True):
            self.assertEqual(self.apply('startup')['state'],'review-required')
            self.assertEqual(self.apply('trial')['state'],'installed')
            self.assertEqual(self.apply('startup')['state'],'present')
            self.assertEqual(patch.sha(self.target.read_bytes()),patch.AIR_TRIAL[-1])
            self.target.write_bytes(factory)
            self.assertEqual(self.apply('startup')['state'],'review-required')
            self.assertEqual(self.target.read_bytes(),factory)
            self.assertEqual(self.apply('trial')['state'],'installed')
            self.assertEqual(self.apply('remove')['state'],'removed')
            self.assertEqual(self.target.read_bytes(),factory)
            self.assertEqual(self.apply('trial')['state'],'disabled')
            with self.assertRaises(patch.Incompatible):
                patch.require_live_action(patch.AIR_TRIAL,'startup')
            with self.assertRaises(patch.Incompatible):
                patch.require_live_action((*patch.AIR_TRIAL[:-1],'changed'),'trial')

    def test_refuse_writes_outside_fixture(self):
        # A non-existent sibling is sufficient to exercise the path guard.
        with self.assertRaises(patch.Incompatible):
            patch.restore(self.app,patch.FIXTURES.parent/'outside','install')

    def test_reject_ambiguous_and_incompatible(self):
        duplicate=self.assets/'duplicate.js'
        duplicate.write_bytes(self.original)
        with self.assertRaises(patch.Incompatible):
            self.apply()
        duplicate.unlink()
        for old,new in [(b'itemId:\x60more\x60',b'itemId:\x60different\x60'),
                        (b'appRail.navigationLabel',b'incompatible'),
                        (b'appRail.more',b'mission-board:rail-v1')]:
            data=self.original.replace(old,new)
            self.target.write_bytes(data)
            with self.assertRaises(patch.Incompatible):
                self.apply()
            self.assertEqual(self.target.read_bytes(),data)

    def test_concurrent_user_edit(self):
        external=self.original+b'\n// change'
        def change(stage,target):
            if stage=='before':
                target.write_bytes(external)
        with self.assertRaises(patch.Incompatible):
            self.apply(hook=change)
        self.assertEqual(self.target.read_bytes(),external)

    def test_verification_failure_restores_original(self):
        def fail(stage,target):
            if stage=='after':
                self.assertIn(patch.START.encode(),target.read_bytes())
                raise RuntimeError('test')
        with self.assertRaises(RuntimeError):
            self.apply(hook=fail)
        self.assertEqual(self.target.read_bytes(),self.original)
        self.assertEqual(list(self.assets.glob('.mission-board-*')),[])

    def test_modified_patch_rejected_preserves_other_patch(self):
        self.apply()
        modified=self.target.read_bytes().replace(b'itemId:\x27mission-board\x27',b'itemId:\x27mission-other\x27')
        self.target.write_bytes(modified)
        with self.assertRaises(patch.Incompatible):
            self.apply()
        self.assertEqual(self.target.read_bytes(),modified)


if __name__=='__main__':
    unittest.main()
