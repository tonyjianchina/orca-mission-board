"""Optional real release acceptance. Clone twice, never write to the source."""
from pathlib import Path
import json
import os
import subprocess
import tempfile
import unittest

from control import Control
from discover import APP, Build
from preflight import HERE, qualified
from restore import action


@unittest.skipUnless(os.environ.get('BOARD_RUN_ISOLATED_INTEGRATION')=='1','explicit macOS clone test')
class MacClone(unittest.TestCase):
    def test_migration_revoke_restore(self):
        source=Build(Path(os.environ.get('BOARD_TEST_APP',APP)))
        self.assertTrue(qualified(source))
        self.assertEqual(source.classify({}),'recorded-installed')
        with tempfile.TemporaryDirectory() as temp:
            root=Path(temp).resolve()
            app=root/'Orca.app'
            subprocess.run(['/bin/cp','-cR',source.app,app],check=True)
            self.assertNotIn(app.resolve(),(source.app,APP))
            lab=Control(app,root/'state',probe=lambda:dict(pluginKey='lab.mission-board',
                pluginVersion='1.7.0',pluginContentHash='isolated',installedAt=1,machineId='lab',
                publisher='lab',sourceKind='git',sourceOrigin='repo',policyVersion=1,capabilityHash='test'))
            before=action(lab,'audit')
            self.assertFalse(before['active'])
            self.assertFalse(lab.root.exists())
            installed=action(lab,'enable-auto',before['hash'],dict(confirm=True,panels=['editor'],
                generation=before['generation'],version=before['version'],appAsarHash=before['appAsarHash']))
            self.assertEqual(installed['scope'],'auto-heal-mac')
            self.assertFalse(action(lab,'coordinate')['forward'])
            self.assertTrue(installed['active'])
            self.assertTrue(installed['capabilities']['nativePicker'])
            self.assertEqual(installed['staleAtCommit'],['editor'])
            evidence=json.loads((HERE/'qualified-runtimes.json').read_bytes())
            row=next(r for r in evidence if r['appAsarHash']==source.asar)
            self.assertEqual(installed['hash'],row['candidateDigest'])
            self.assertEqual(installed['bridgeGen'],row['bridgeGen'])
            options=dict(event=installed['installEventId'])
            for mode,expected in [('consume',True),('consume',False),('confirm',True),('consume',False)]:
                self.assertEqual(action(lab,mode,options=options)['consumed'],expected)
            self.assertTrue(action(lab,'audit')['firstLaunchConfirmed'])
            restored=action(lab,'revoke-revert',installed['hash'])
            self.assertEqual(restored['state'],'factory')
            self.assertFalse(restored['active'])
            self.assertEqual(restored['scope'],'revoked')
            self.assertEqual(Build(app).raw,source.factory)
            subprocess.run(['/usr/bin/codesign','--verify','--strict',app],check=True)
            source.check()
            self.assertEqual(source.target.read_bytes(),source.raw)
