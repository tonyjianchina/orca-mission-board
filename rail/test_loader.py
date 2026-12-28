"""Exercise the local ASAR file protocol without opening Orca or creating UI."""
import json
import os
from pathlib import Path
import plistlib
import shutil
import subprocess
import tempfile

import restore as patch


HERE = Path(__file__).resolve().parent
ELECTRON = patch.FIXTURES/'qa/node_modules/electron/dist/Electron.app/Contents/MacOS/Electron'
BAD_HASH = 'e2d55169879fd6c8a1e986b364b989653a3485834758cc73c8224b5d158c832e'


def exercise(root):
    patch.require_fixture(root)
    app = root/'Orca.app'
    source = patch.APP/'Contents'
    contents = app/'Contents'
    resources = contents/'Resources'
    out = resources/'app.asar.unpacked/out'
    backups = root/'backups'
    framework = source/'Frameworks/Electron Framework.framework/Resources/Info.plist'
    assert plistlib.loads(framework.read_bytes())['CFBundleVersion']=='45.8.2'
    assert ELECTRON.is_file()
    out.mkdir(parents=True)
    runtime = app/framework.relative_to(patch.APP)
    runtime.parent.mkdir(parents=True)
    shutil.copy2(framework,runtime)
    shutil.copy2(source/'Info.plist',contents/'Info.plist')
    shutil.copy2(source/'Resources/app.asar',resources/'app.asar')
    subprocess.run(['cp','-cR',source/'Resources/app.asar.unpacked/out/renderer',out],check=True)
    version,target,_,current,_,original,candidate = patch.locate(app)
    assert version=='1.4.323' and patch.sha(original) in (patch.AIR_TRIAL[3],patch.PRO_GROUPED[3])
    _,badge_file,_,_,_,badge_base,badge_candidate = patch.locate_badges(app)
    badge_file.write_bytes(badge_base)
    (root/'badge-base.js').write_bytes(badge_base)
    if current!=original:
        target.write_bytes(original)
    (root/'baseline.js').write_bytes(original)
    failures = list((patch.BACKUPS/version).glob(BAD_HASH[:12]+'-*/'+target.name))
    # The historical v1 failure was captured on Pro only.
    if not failures:
        assert patch.sha(original)==patch.AIR_TRIAL[3]
    archive_hash = patch.sha((resources/'app.asar').read_bytes())
    env = dict(os.environ,BOARD_TEST_DIR=str(root))
    env.pop('ELECTRON_RUN_AS_NODE',None)
    graph = [str(ELECTRON),'--experimental-vm-modules',str(HERE/'test_graph.cjs')]
    node_env = dict(env,ELECTRON_RUN_AS_NODE='1')
    subprocess.run([*graph,'collect'],env=node_env,check=True,timeout=20)

    def load(label,expected,syntax_error=False):
        print(label,flush=True)
        result = subprocess.run([ELECTRON,'--no-startup-window','--disable-background-networking',
                                 '--user-data-dir='+str(root/'profile'),HERE/'test_loader.cjs'],
                                env=env,capture_output=True,text=True,timeout=45)
        if result.returncode:
            raise RuntimeError(result.stderr[-1000:])
        print(result.stdout,flush=True)
        observations = [json.loads(line) for line in result.stdout.splitlines() if line.startswith('{')]
        assert len(observations)==2 and observations[0]==observations[1]
        assert observations[0]['sha256']==patch.sha(expected)
        assert (root/'received'/target.name).read_bytes()==expected
        parsed = subprocess.run(graph,env=node_env,capture_output=True,text=True,timeout=20)
        if syntax_error:
            assert parsed.returncode and 'SyntaxError Unexpected end of input' in parsed.stderr
            print('Reproduced SyntaxError: Unexpected end of input')
        else:
            if parsed.returncode:
                raise RuntimeError(parsed.stderr[-1000:])
            print(parsed.stdout.strip())

    load('baseline',original)
    if failures:
        assert len(failures)==1
        broken = failures[0].read_bytes()
        assert patch.sha(broken)==BAD_HASH
        target.write_bytes(broken)
        patch.check_module(broken)
        try:
            patch.restore(app,backups,'install')
            raise AssertionError('oversize script accepted')
        except patch.Incompatible:
            assert target.read_bytes()==broken
        load('v1',broken[:len(original)],syntax_error=True)
        target.write_bytes(original)
    assert patch.restore(app,backups,'install')['state']=='installed'
    assert patch.restore(app,backups,'install')['state']=='present'
    load('v2',candidate)
    subprocess.run([patch.NODE,HERE/'test_entry.cjs'],env=env,check=True,timeout=10)
    assert patch.restore(app,backups,'badges-install')['state']=='installed'
    assert patch.restore(app,backups,'badges-check')['state']=='present'
    air = candidate.replace(b'preferProjectGrouping:!1',b'preferProjectGrouping:!0')
    grouped = candidate.replace(b'preferProjectGrouping:!0',b'preferProjectGrouping:!1')
    assert patch.sha(air)==patch.AIR_TRIAL[-1]
    assert patch.sha(grouped)==patch.PRO_GROUPED[-1]
    for variant,script in [('grouped-off',air),('grouped-on',grouped)]:
        target.write_bytes(script)
        load('Bot badges / '+variant,script)
        assert (root/'received'/badge_file.name).read_bytes()==badge_candidate
        subprocess.run([patch.NODE,HERE/'test_badge.cjs'],env=env,check=True,timeout=10)
    target.write_bytes(candidate)
    assert patch.restore(app,backups,'badges-remove')['state']=='removed'
    assert target.read_bytes()==candidate
    assert patch.restore(app,backups,'startup')['state']=='present'
    assert badge_file.read_bytes()==badge_base
    assert patch.restore(app,backups,'remove')['state']=='removed'
    assert patch.restore(app,backups,'install')['state']=='disabled'
    load('rollback',original)
    assert (root/'received'/badge_file.name).read_bytes()==badge_base
    assert patch.sha((resources/'app.asar').read_bytes())==archive_hash


def exercise_324_variants(root):
    app = root/'Orca.app'
    backups = root/'backups'
    subprocess.run(['/bin/cp','-cR',patch.APP,app],check=True)
    _,target,_,_,_,base,_ = patch.locate(app)
    worktrees = target.with_name(patch.WORKTREE_FILE_324)
    badge = patch.locate_badges(app)
    badge[1].write_bytes(badge[5])
    for value,expected in [(b'!0',patch.BADGE_RAIL_324),(b'!1',patch.BADGE_GROUPED_324)]:
        for file,source in [(target,base),(worktrees,worktrees.read_bytes())]:
            preference = b'preferProjectGrouping:'+value
            file.write_bytes(source.replace(b'preferProjectGrouping:!1',preference)
                             .replace(b'preferProjectGrouping:!0',preference))
        record = patch.locate(app)
        assert patch.release_key(record)==expected
        assert patch.verify_upgrade(record)==expected
        assert patch.restore(app,backups,'startup')['state']=='installed'
        assert patch.sha(target.read_bytes())==expected[-1]
        assert patch.restore(app,backups,'startup')['state']=='present'
        assert patch.verify_upgrade(patch.locate(app),check_badges=True)==expected
        assert badge[1].read_bytes()==badge[5]
        print('Verified rail, native read and opt-in Bot badges',expected[-1])


if __name__=='__main__':
    record = patch.locate(patch.APP)
    if record[0] == patch.AIR_TRIAL[0]:
        with tempfile.TemporaryDirectory(dir=patch.FIXTURES) as temp:
            exercise(Path(temp))
    else:
        assert patch.verify_upgrade(record) == patch.release_key(record)
        print('Verified point release',record[0])
        if record[0]=='1.4.324':
            with tempfile.TemporaryDirectory(dir=patch.FIXTURES) as temp:
                exercise_324_variants(Path(temp))
