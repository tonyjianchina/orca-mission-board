"""One launchd job per ShipIt installation. No window or keyboard control."""
from contextlib import closing
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime
import fcntl
import importlib.util
import json
import os
from pathlib import Path
import re
import select
import sqlite3
import subprocess
import tempfile
import time


PROJECT = Path(__file__).resolve().parent
SHIPIT = Path.home() / 'Library/Caches/com.stablyai.orca.ShipIt'
DATA = Path.home() / 'Library/Application Support/orca'
TARGET = 'file:///Applications/Orca.app/'
REQUEST = b'Detected this as an install request'
MOVED = b' to file:///Applications/Orca.app/'
COMPLETE = b'Installation completed successfully'
LAUNCHED = b'Successfully launched application at file:///Applications/Orca.app/'
SIGNER = ('-R=anchor apple generic and identifier "com.stablyai.orca" '
          'and certificate leaf[subject.OU] = "6CX3WHS9HZ"')


def log(message):
    print(datetime.now().isoformat(timespec='milliseconds'), message, flush=True)


def check(condition, message):
    if not condition:
        raise RuntimeError(message)


def active_release():
    plugins = DATA / 'plugins'
    entries = json.loads((plugins / 'plugins.lock.json').read_bytes())['plugins']
    # This optional ShipIt watcher only trusts locally built release copies.
    # Repository installs use the packaged startup verifier.
    matches = [(key, item) for key, item in entries.items()
               if re.fullmatch(r'[\w-]+\.mission-board', key)
               and item['source'].get('kind') == 'local-path']
    check(len(matches) == 1, '未找到唯一的本机看板')
    plugin, item = matches[0]
    version = item['version']
    digest = item['contentHash']
    check(re.fullmatch(r'\d+\.\d+\.\d+', version) and
          tuple(map(int, version.split('.'))) >= (1, 2, 6), '看板版本需复核')
    check(re.fullmatch('[0-9a-f]{64}', digest) and
          (plugins / plugin / 'current').read_text().strip() == digest, '看板正在更新')
    source = PROJECT / '.orca/releases' / version
    check(item['source'] == {'kind': 'local-path', 'path': str(source)}
          and source.resolve() == source, '未知的看板来源')
    # A same-version rebuild can be staged before the installed worker updates.
    pinned = source.with_name(version + '-' + digest)
    if pinned.is_dir():
        check(pinned.resolve() == pinned, '看板发布目录异常')
        source = pinned
    installed = plugins / plugin / digest
    for file in source.rglob('*'):
        if file.is_file():
            local = installed / file.relative_to(source)
            check(file.resolve() == file and local.resolve() == local and
                  file.read_bytes() == local.read_bytes(), '看板发布文件不匹配')
    check((installed / 'rail/restore.py').is_file(), '看板未安装')

    # Read only the three settings governing this plugin, including during quit.
    profile, = (DATA / 'profiles').glob('*/profile-state.db')
    with closing(sqlite3.connect(profile.as_uri() + '?mode=ro', uri=True, timeout=0.2)) as db:
        enabled, consent, disabled = db.execute("""
            SELECT json_extract(payload, '$.pluginSystemEnabled'),
                   json_extract(payload, ?),
                   EXISTS(SELECT 1 FROM json_each(payload, '$.disabledPlugins') WHERE value=?)
            FROM profile_state_documents WHERE domain='settings'
        """, (f'$.pluginConsents."{plugin}"', plugin)).fetchone()
    check(enabled == 1 and consent and consent == item['capabilityHash'] and not disabled,
          '看板已停用或权限已变化')
    return source, digest


def load_rail(source):
    spec = importlib.util.spec_from_file_location('restore', source / 'rail/restore.py')
    rail = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(rail)
    # The local QA tools are deliberately excluded from plugin releases.
    rail.QA = PROJECT / '.orca/qa'
    return rail


def staged_app():
    state = json.loads((SHIPIT / 'ShipItState.plist').read_bytes())
    check(state.get('bundleIdentifier') == 'com.stablyai.orca' and
          state.get('targetBundleURL') == TARGET, '升级目标不匹配')
    for folder in SHIPIT.glob('update.*'):
        candidate = folder / 'Orca.app'
        if candidate.as_uri() + '/' == state['updateBundleURL'] and candidate.is_dir():
            check(candidate.resolve() == candidate, '升级目录异常')
            return candidate
    return None


def factory(rail, app):
    info = app / 'Contents/Info.plist'
    before = rail.identity(info)
    # Static inspection can overlap the signature check. Only the signed
    # original is eligible for the isolated Electron and React tests.
    with ThreadPoolExecutor(max_workers=1) as pool:
        signature = pool.submit(subprocess.run,
                                ['/usr/bin/codesign', '--verify', '--strict', SIGNER, app],
                                capture_output=True, check=True, timeout=12)
        record = rail.locate(app)
        rail.check_module(record[6])
        signature.result()
    check(before == rail.identity(info) and record[3] == record[5], '原始版本已变化')
    return record


def preflight(rail, record):
    # ShipIt can move the source while a full renderer copy is in progress.
    # Freeze the static import closure and all files checked by locate().
    app = record[1].parents[6]
    assets = record[1].parent
    key = rail.release_key(record)
    electron = rail.QA / 'node_modules/electron/dist/Electron.app/Contents/MacOS/Electron'
    graph = Path(rail.__file__).with_name('test_graph.cjs')
    with tempfile.TemporaryDirectory(dir=rail.QA, prefix='shipit-') as tmp:
        root = Path(tmp)
        snapshot = root / 'Orca.app'
        snapshot.symlink_to(app, target_is_directory=True)
        env = dict(os.environ, BOARD_TEST_DIR=tmp, BOARD_QA_ROOT=str(rail.QA),
                   ELECTRON_RUN_AS_NODE='1')
        # collect only reads the module graph. Its output goes to root/graph.json.
        subprocess.run([electron, '--experimental-vm-modules', graph, 'collect'],
                       env=env, check=True, capture_output=True, timeout=10)
        snapshot.unlink()
        names = json.loads((root / 'graph.json').read_bytes())
        check(all(re.fullmatch(r'[\w.$-]+\.js', name) for name in names), '依赖路径异常')
        files = {assets / name for name in names}
        files.update(path for path, _ in record[4])
        entries = rail.archive_renderer(record[1].parents[4] / 'app.asar')['assets']['files']
        for path in files:
            data = path.read_bytes()
            if path.parent == assets:
                rail.verify_entry(entries[path.name], data)
            dest = snapshot / path.relative_to(app)
            dest.parent.mkdir(parents=True, exist_ok=True)
            dest.write_bytes(data)
        isolated = rail.locate(snapshot)
        check(rail.release_key(isolated) == key, '隔离副本与原件不符')
        return rail.verify_upgrade(isolated)


def recent_install(stream):
    stream.seek(max(0, os.fstat(stream.fileno()).st_size - 16384))
    tail = stream.read()
    start = tail.rfind(REQUEST)
    if start < 0:
        return None
    lines = tail[tail.rfind(b'\n', 0, start) + 1:]
    # A cached log, an ordinary restart or a later launch alone cannot trigger a write.
    stamps = re.findall(rb'(?m)^(\d{4}-\d\d-\d\d \d\d:\d\d:\d\d\.\d{3}) ShipIt\[', lines)
    if stamps and 0 <= time.time() - datetime.fromisoformat(stamps[-1].decode()).timestamp() < 30:
        return lines
    return None


def wait_for(stream, queue, event, marker):
    while True:
        lines = recent_install(stream)
        check(lines and lines.splitlines()[0] == event, '安装已过期或已切换')
        if marker in lines:
            return lines
        check(queue.control(None, 1, 30), '等待安装超时')


def recover(rail, release, stream, queue, lines):
    event = lines.splitlines()[0]
    check(not rail.paused(rail.BACKUPS), '已暂停活动栏恢复')
    proof = None
    if MOVED not in lines:
        stage = staged_app()
        if stage:
            try:
                proof = preflight(rail, factory(rail, stage))
                check(proof, '新版尚未通过验证')
                log(f'{proof[0]} 隔离验证通过')
            except (FileNotFoundError, subprocess.CalledProcessError, rail.Incompatible):
                # ShipIt may move its staging tree while we are copying resources.
                if stage.exists():
                    raise
                log('安装包已移走，改用安装后的原件重新验证')
    wait_for(stream, queue, event, MOVED)
    app, backups = rail.APP, rail.BACKUPS
    record = factory(rail, app)
    if not proof:
        proof = preflight(rail, record)
    check(proof and rail.release_key(record) == proof, '安装版本与验证结果不符')
    lines = wait_for(stream, queue, event, LAUNCHED)
    check(lines.index(MOVED) < lines.index(COMPLETE) < lines.index(LAUNCHED),
          '升级过程不完整')
    with (backups / 'rail.lock').open('a') as lock:
        fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)

        def guard(phase, target):
            if phase == 'before':
                check(active_release() == release, '验证期间看板版本已变化')

        backup = rail.apply_change(record, record[6], backups, 'startup', guard, proof)
        log(f'{proof[0]} 左侧入口已就绪，原件备份 {backup}')


def main():
    with (SHIPIT / 'ShipIt_stderr.log').open('rb', buffering=0) as stream, closing(select.kqueue()) as queue:
        queue.control([select.kevent(stream.fileno(), filter=select.KQ_FILTER_VNODE,
                                     flags=select.KQ_EV_ADD | select.KQ_EV_CLEAR,
                                     fflags=select.KQ_NOTE_WRITE)], 0)
        lines = recent_install(stream)
        if not lines or LAUNCHED in lines:
            return
        release = active_release()
        rail = load_rail(release[0])
        recover(rail, release, stream, queue, lines)


if __name__ == '__main__':
    try:
        main()
    except Exception as exc:
        log(f'已停止提前加载，交由看板启动检查处理 · {type(exc).__name__} {exc}')
