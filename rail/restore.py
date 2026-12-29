"""Orca rail audit and version-gated restore."""
import argparse
import ctypes
import fcntl
import hashlib
import json
import os
from pathlib import Path
import plistlib
import re
import shutil
import stat
import struct
import subprocess
import sys
import tempfile

APP = Path('/Applications/Orca.app')
BACKUPS = Path.home()/'Documents/备份/Orca/mission-board'
PANEL_BACKUPS = Path.home()/'Library/Application Support/orca/mission-board/rail-backups'
IDENT = r'[a-zA-Z_$][a-zA-Z0-9_$]*'
START = '/*mission-board:rail-v2*/'
END = '/*mission-board:end*/'
BLOCK = re.compile(re.escape(START) + r'.*?' + re.escape(END), re.S)
PAYLOAD = Path(__file__).with_name('entry.js').read_text().rstrip()
ENTRY = '__localMissionBoardEntry'
FIXTURES = Path(__file__).resolve().parents[1]/'.orca'
QA = Path(__file__).resolve().parents[1]/'.orca/qa'
RUNTIME = '45.8.2'
# Keep approval with the plugin, never infer it from a matching shape.
# Tuple: Orca version, Electron version, ASAR, base JS, candidate JS (SHA-256).
AIR_TRIAL = (
    '1.4.323', '45.8.2',
    '4fe7e0392a5a13143bcc1ca47eb7bcbdf7582e9e26ae14c2bc9108fa41a31082',
    '72e942c1f6cb88f4c71ac1c52e0ae927a8dbca87f59935827ed7dab3bb127629',
    '0a29ad6ee5f18fbe18885813927c84c1e380ecee7e7b5e662370203b368b1418',
)
# The second variant keeps the existing host grouping preference. It is
# byte-identical to the Air build after normalizing that single preference.
PRO_GROUPED = (
    *AIR_TRIAL[:3],
    '00901605241526c1cb3a416ff0dc3e1f825d5551e8a9bad2e8f005a3aecf91f6',
    '088e0c64a7f4e39b0d2d92d496d3c32d48db48b18de16b10cb1e0590466a16dc',
)
DEPS = 'const __vite__mapDeps=(i,m=__vite__mapDeps,d=(m.f||(m.f='
DEPS_END = ')))=>i.map(i=>d[i]);'
PACKED_END = '.split("|").map(p=>"./"+p)'
MIXED_END = '.split("|").map(p=>"./"+p+(p.endsWith(".css")?"":".js"))'
NAME = re.compile(r'[A-Za-z0-9_.$-]+')
# The optional Bot count adapter is an independent, explicit trial. Loading
# the plugin or restoring the activity rail never installs this resource.
BADGE_FILE = 'I18nProvider-BXDZ2Rq6.js'
BADGE_MARK = '/*mission-board:badges*/'
BADGE_END = '.split("|").map(p=>"./"+p+".js")'
BADGE_RELEASE = (
    *AIR_TRIAL[:3],
    'e0fe4d87869992caf93c44c71d4ecf88261606f7891f2b8f370d134f1cc6a4c2',
    '70a7fd51708c1c25ccc8957652173fc2a785c36be0f42b673a1262e63fa109b5',
)
# For the optional 323 provider, pin the existing full module and the
# replacement adapter separately. Only the suffix after BADGE_MARK changes.
BADGE_ADAPTER_323 = '06cdce1367418bc3f2bfaf9667bc0887a5bd146267c695c489ae02353ff6daf0'
BADGE_FILE_324 = 'I18nProvider-BPrCT72Y.js'
# The 324 rail includes the native read bridge. Bot badges remain opt-in.
BADGE_RAIL_324 = (
    '1.4.324', RUNTIME,
    '38dde609b9e31b39aabf0e9ea90f3f88eb97fd1c907c384d5b786235c1d5ac98',
    '2337b411ad7041c3c9d35babf2dc096aad89ded2c640672bafbe8bf6e58a436f',
    'c68a9974dc88b122ead5158e1332c2b05c1cff82c00bcdf4cced18f730fbb391',
)
BADGE_GROUPED_324 = (
    *BADGE_RAIL_324[:3],
    'bd0741dfdd6d05cf9a59508a4c9175cc29ce2c318ca8c5ad867e5a8ccc54541e',
    '3c85446fdee9538a123bed8c321d94a7b7b6c9bbe07f916b7ccbc20d2a569d41',
)
WORKTREE_FILE_324 = 'WorktreeList-C1WVeL5N.js'
BADGE_RELEASE_324 = (
    *BADGE_RAIL_324[:3],
    '48e1ebd20a7026451947f8c68302f2514a061ef0409e4fdd475276cceda5ec95',
    '6b9c6585f7677de41425ebe3b14cb6494d06360f0b648cbeb91a90efded87631',
)
# Previous, equal-length installations are valid inputs only. Neither these
# hashes nor the optional Bot provider authorize a startup write.
LEGACY_RAIL = frozenset((
    'e88a37283d67c3fd0bc160b0e095add6aec933279c11dbc57b894f1746a1e0ff',
    '4754b63ec01dff4d4f1194fb298af97bd155cc405ee47b39fd234540273f9293',
    '4e95ff407b88b4717a2e47e9ec594156fba3f4ed269d8bb74a7e2e73406dfc64',
    '714cb3a38a38e31c11d2706142df0bc76cac39c4fc7e16c31b621e59ecb8d41d',
    '93fd32bd7cf5f0569ff2bc81a2eae0d8ec6a0b124e1815a3aac0f270ef438f0d',
    '312bfc46b42338e9904b04afd6c445f565ee71770416aa5cc9667b11cccd5366',
    'ff2e43b1f2fbd246268ea1852986a1152da022e0406f03715ca9a6bb1b993440',
    '3a49726db701aadca3d4fed88b67fcf51c9467c4951d2f2caabf383c2476b1d7',
    '95d8ce5b42f322a09b2650813afbd779e4a32ba898f9c707ef8d5171f9826b1e',
    'f231150e05447b40c9aab12ea6cc2064a49e9300bb15c3cbbaeb83696246cac3',
    'aa42fdf3d2b1399b34c05bf7148be72e6c458df3635afc277641470a53aad0f0',
    'c4121ed785213da88f56461832dadeb8bf03093ee9534e4dfb1f7c530cbf1f3b',
    'd09698abb7becd3c7f0fa8a01442347fb46308d60286596055e6793f956c5f9d',
    'b9f9dfc86a15615a7083d5c2de8dc4cf6b0ede87b6e46f4936902444c7f9af71',
    'df6c7d0fec3243b033b34632cf475bd8780660b8c7c38f63115e7938a8951529',
    'bb67f5c1f377519851c212541502774aceea329de068bb2aa8363a4fab9c81c0',
))
LEGACY_BADGE_324 = '00ab9dce1c7d681327104baf89a051aaa13481783bea4e7d4388b9e0d14f3984'
# test_loader.py replays both 324 grouping variants with and without the
# optional provider. A packaged worker needs no Electron QA installation.
# 326 reuses only the navigation code. Its native read reducers are not used.
NAV_MODULES_326 = ('I18nProvider-DpjNsMp3.js', 'worktree-activation-D8hTLBgJ.js',
                   'open-existing-structured-session-BxSLruL7.js',
                   'structured-agent-session-tab-activation-D0mhU3Dp.js',
                   'paired-chat-tab-reply-DeeCOT92.js')
RAIL_326 = (
    '1.4.326', RUNTIME,
    '1a9d4658e2ba8db40317c96b1f37415639e3266be4496da7cfe397de327af52d',
    '6c4916d684d0318127edd20fc6e5efba75dc2a299445b3090bbdea24f25f982b',
    '4b9fd5f5117bb1e44ab6a01f8c46381fea89fa7e7eb50c4d6dcee3a0e1d2cb43',
)
GROUPED_326 = (
    *RAIL_326[:3],
    '0d7688af862522a112539454cc84ca00757d8a3c96992296167d114a45c791e7',
    '59d1ecc84679c81961e90867559da47995eee2358ce69d24960dc49f9e2073a9',
)
APPROVED_RELEASES = frozenset((AIR_TRIAL,PRO_GROUPED,BADGE_RAIL_324,BADGE_GROUPED_324,
                               RAIL_326,GROUPED_326))


class Incompatible(Exception):
    pass


def require(condition, message):
    if not condition:
        raise Incompatible(message)


def sha(data):
    return hashlib.sha256(data).hexdigest()


def single(pattern, text, label):
    matches = list(re.finditer(pattern, text))
    require(len(matches) == 1, label + '结构不唯一或已变更')
    return matches[0]


def find_node():
    # GUI workers may omit /usr/local/bin and Homebrew from PATH. Ignore
    # empty and relative entries so the workspace cannot supply ./node.
    directories = ['/usr/local/bin', '/opt/homebrew/bin', '/usr/bin',
                   *os.environ.get('PATH', '').split(os.pathsep)]
    for directory in dict.fromkeys(directories):
        if not os.path.isabs(directory):
            continue
        binary = shutil.which('node', path=directory)
        if not binary:
            continue
        try:
            probe = subprocess.run([binary, '--version'], capture_output=True, timeout=3)
        except (OSError, subprocess.TimeoutExpired):
            continue
        if probe.returncode == 0 and probe.stdout.startswith(b'v'):
            return binary
    return None


NODE = find_node()


def check_module(data):
    require(NODE, '找不到可用的 Node.js')
    check = subprocess.run([NODE, '--input-type=module', '--check'], input=data,
                           stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, timeout=5)
    require(check.returncode == 0, '渲染模块语法检查失败')


def marked(text):
    return START + text + END


def read_payload(navigation_only=False):
    # Only the 324 renderer has the verified K store binding and reducers.
    bridge = Path(__file__).with_name('native.js').read_text()
    edits = {
        'let unsubscribe': 'let unsubscribe, bridge, lastNavigation',
        'setItem(null)': 'bridge?.stop(); bridge = null; setItem(null)',
        'setItem({pluginKey, count:Number(match[1]),': """
          const token = state[pluginKey].navigation?.text
          if (token && token !== lastNavigation) {
            lastNavigation = token
            void navigateBoardTask(plugins,pluginKey,token,()=>!disposed)
          }
          const unread = Number(counts.text.match(/([0-9]+) 未读/)?.[1] || 0)
          const sync = counts.text.includes(' 未读')
          if (bridge && (!sync || bridge.pluginKey !== pluginKey)) {
            bridge.stop()
            bridge = null
          }
          if (sync) {
            bridge ??= watchBoardReads(K, plugins, pluginKey)
            void bridge.poll()
          }
          setItem({pluginKey, count:Number(match[1]) || unread, orange:!Number(match[1]),""",
        'disposed = true': 'disposed = true; bridge?.stop()',
        "background:'var(--destructive,#dc3948)'":
            "background:item.orange?'#e88309':'var(--destructive,#dc3948)'"
    }
    entry = PAYLOAD
    for anchor, replacement in edits.items():
        require(entry.count(anchor)==1, '已读同步入口结构变化')
        entry = entry.replace(anchor,replacement)
    if navigation_only:
        # The command accepts an empty turn list as a heartbeat. Keep the
        # retry path for a missed status notification without touching panes.
        start = bridge.index('async function syncBoardReads(')
        stop = bridge.index('function watchBoardReads(')
        bridge = bridge[:start] + '''
async function pollBoardNavigation(store, plugins, pluginKey, current) {
  const reply = await plugins.invokeCommand({
    pluginKey, commandId:'syncRead', args:{turns:[],panelRouting:true}
  })
  if (reply?.token && current()) void navigateBoardTask(plugins,pluginKey,reply.token,current)
}
''' + bridge[stop:].replace('syncBoardReads(', 'pollBoardNavigation(')
        bridge = bridge.replace('./open-existing-structured-session-DUHE_Ey5.js',
                                './'+NAV_MODULES_326[2])
        # Use Orca's tab switcher. In 326 it also activates the session
        # on the paired runtime so the next inventory keeps the selection.
        start = bridge.index('state.focusGroup(')
        end = bridge.index('const latest = K.getState()', start)
        bridge = bridge[:start] + '''
      const target = local ? {kind:'local'} : {kind:'environment',environmentId:host}
      if (!S1({worktreeId:worktree,tabId:tab.id,sessionId:session,target})) return 'failed'
      if (!local) await new Promise(resolve=>setTimeout(resolve,900))
      if (!current() || !selected(K.getState())) return 'cancelled'
      ''' + bridge[end:]
        bridge = bridge.replace('Gi(tab.id)', '')
        bindings = {'K':'H', 'Eh':'Vm', 'no':'kie'}
        # Each alias was checked against the named exports of the pinned
        # build. Only substitute whole identifiers at the bridge call sites.
        bridge = re.sub(r'\b(K|Eh|no)(?=\.getState\(|\()',lambda m:bindings[m[0]],bridge)
        entry = entry.replace('watchBoardReads(K,', 'watchBoardReads(H,')
    return '\n'.join(line.strip() for line in (entry+'\n'+bridge).splitlines()
                     if line.strip() and not line.strip().startswith('//'))


def inject(source, payload=PAYLOAD):
    """Match the two overflow variants, their common parent and the native tile."""
    require('mission-board:' not in source and ENTRY not in source and
            'useLocalMissionBoardRail' not in source, '检测到未知看板修改')
    anchor = single(r'appRail\.navigationLabel', source, '主活动栏').start()
    begin = source.rfind('function ', 0, anchor)
    end = source.find('}function ', anchor)
    require(0 <= begin < anchor < end and end - begin < 35000, '活动栏函数边界变化')
    rail = source[begin:end]
    require('appRail.toolsLabel' in rail and 'role:\x60toolbar\x60' in rail and
            '"aria-orientation":\x60vertical\x60' in rail and 'data-app-rail-item' in rail,
            '竖排活动栏不兼容')

    # Bind the current bundle's generated identifiers rather than assuming
    # minified variable names survive the next release.
    react = single(r'(' + IDENT + r')\.useState\(null\),'+IDENT+r';', rail, '活动栏状态')[1]
    require(react + '.useLayoutEffect(' in rail, 'React 生命周期不兼容')
    top = single(r'(' + IDENT + r')\.jsxs\(\x60div\x60,\{className:\x60flex flex-col items-center gap-3\.5\x60,children:\[(' +
                 IDENT + '),(' + IDENT + '),(' + IDENT + '),(' + IDENT + r')\]\}\)', rail, '顶部按钮组')
    jsx, home, activity, tiles, last = top.groups()
    js = re.escape(jsx)
    tile = single(re.escape(tiles) + '=' + IDENT + r'\.map\(' + IDENT + '=>' + js +
                  r'\.jsx\((' + IDENT + r'),\{tooltip:[^,]+,children:' + js +
                  r'\.jsx\((' + IDENT + r'),\{itemId:', rail, '原生工具提示及按钮')
    tooltip, button = tile.groups()
    require(home + '=' + jsx + '.jsx(' + tooltip + ',{tooltip:' in rail and
            activity + '=' in rail and 'itemId:\x60workspaces\x60' in rail,
            '工作区或活动入口结构已变更')
    variants = single(re.escape(last) + '='+IDENT+r'\.more\?' + js +
                      r'\.jsx\((' + IDENT + r'),\{tabStop:' + IDENT +
                      r'===\x60more\x60,customizeRows:[^;]{1,600}?\):' + js +
                      r'\.jsx\((' + IDENT + r'),\{rows:' + IDENT +
                      r',tabStop:' + IDENT + r'===\x60customize\x60\}\)', rail, '更多与自定义菜单')
    for name, kind in zip(variants.groups(), ['more','customize']):
        fn = single(r'function ' + re.escape(name) + r'\(',source,kind).start()
        body = source[fn:source.index('}function ',fn)]
        require(jsx+'.jsx('+button+',{ref:' in body and 'itemId:\x60'+kind+'\x60' in body,
                '菜单按钮关联已变更')
    budget = single(r',(' + IDENT + ')=' + IDENT + r'\((' + IDENT +
                    r')\.length,Math\.max\(0,' + IDENT + '-' + IDENT + r'\)\),' +
                    IDENT + r'=\2\.slice\(0,\1\.shownDestinations\)', rail, '按钮高度预算')
    notice = single(r'(' + IDENT + r')\.error\(' + IDENT +
                    r'\(\x60auto\.App\.pluginCommandFailed\x60', source, '命令反馈')[1]
    require('window.api.plugins.invokeCommand({pluginKey:' in source and
            'data-app-rail-item' in source and 'appRail.more' in source,
            '插件命令接口已变更')
    require(budget.start() < top.start(), '高度预算计算顺序已变更')
    args = ','.join([react,jsx,button,tooltip,'message=>'+notice+'.error(message)'])
    # The map above produces a fresh array, part of the memoized group's inputs.
    require(re.search(r'!=='+re.escape(tiles)+r'\|\|[^?]{1,50}!=='+re.escape(last)+r'\?',rail),
            '顶部按钮组缓存条件已变更')
    edits = [
        (budget.start(), ','+ENTRY+'=useLocalMissionBoardRail('+args+')'),
        (budget.start()+budget[0].index(')),'), '-('+ENTRY+'?1:0)'),
        (top.end(5), ','+ENTRY)
    ]
    for offset, addition in reversed(edits):
        rail = rail[:offset]+marked(addition)+rail[offset:]
    return source[:begin]+rail+source[end:]+marked('\n'+payload+'\n')


def dependency_table(line):
    """Accept only the exact flat array emitted by Vite. No JS evaluation."""
    require(line.startswith(DEPS) and line.endswith(DEPS_END), '依赖表结构已变化')
    value = line[len(DEPS):-len(DEPS_END)]
    if value.endswith((PACKED_END,MIXED_END)):
        suffix = MIXED_END if value.endswith(MIXED_END) else PACKED_END
        names = json.loads(value[:-len(suffix)])
        require(isinstance(names,str), '压缩依赖表类型异常')
        paths = ['./'+name+('.js' if suffix==MIXED_END and not name.endswith('.css') else '')
                 for name in names.split('|')]
    else:
        paths = json.loads(value)
    require(isinstance(paths,list) and paths and
            all(isinstance(p,str) and p.startswith('./') and NAME.fullmatch(p[2:]) for p in paths),
            '依赖路径结构已变化')
    return paths


def plan(source, allow_reads=True):
    require('mission-board:rail-v1' not in source, '拒绝使用截断风险旧补丁')
    require(source.count(START) == source.count(END) and source.count(START) in (0,4),
            '已有看板补丁标记不完整')
    first,rest = BLOCK.sub('',source).split('\n',1)
    paths = dependency_table(first)
    original = DEPS+json.dumps(paths,separators=(',',':'))+DEPS_END
    packed = DEPS+json.dumps('|'.join(p[2:] for p in paths))+PACKED_END+DEPS_END
    require(dependency_table(packed)==paths, '依赖表还原校验失败')
    base = original+'\n'+rest
    def padded(payload):
        candidate = inject(packed+'\n'+rest,payload)
        padding = len(base.encode())-len(candidate.encode())
        require(padding>=0, '字节预算不足，已拒绝增长归档资源')
        return candidate[:-len(END)] + ' '*padding + END

    previous = padded(PAYLOAD)
    require_read = allow_reads and './I18nProvider-BPrCT72Y.js' in base
    navigation_only = allow_reads and './I18nProvider-DpjNsMp3.js' in base
    if navigation_only:
        require(all(name in base for name in NAV_MODULES_326[:4]) and
                all(alias in base for alias in ('Tt as H,','pK as kie,','n as S1}from"./structured-agent-session-tab-activation-D0mhU3Dp.js"','n as Vm,')) and
                'let e=H.getState();return e.agentStatusByPaneKey.projection.' in base,
                '1.4.326 原生跳转接口已变化')
    if require_read:
        require('let e=K.getState();return e.agentStatusByPaneKey.projection.' in base,
                '原生已读状态接口已变化')
        require('n as Eh,' in base and 'worktree-activation-CvBPP1uX.js' in base
                and 'VW as no,' in base and 'Sj as Gi,' in base, '原生跳转接口已变化')
    if require_read or navigation_only:
        # Omit the repeated JS extension to fit the navigation bridge in the
        # original ASAR slot. Retain every CSS entry and verify every index.
        names = '|'.join(path[2:].removesuffix('.js') for path in paths)
        packed = DEPS+json.dumps(names)+MIXED_END+DEPS_END
        require(dependency_table(packed)==paths, '跳转依赖表还原校验失败')
    patched = padded(read_payload(navigation_only)) if require_read or navigation_only else previous
    # Electron's ASAR URL loader uses the header size even for unpacked
    # files. Keep the four reversible edits and pad inside the last block.
    require(source in (base,previous,patched) or sha(source.encode()) in LEGACY_RAIL,
            '已有看板补丁内容不匹配')
    return base,patched


def badge_323_digest(candidate):
    # Verify the new adapter, then reproduce the previously pinned module
    # for the prefix and padding check. The old lookup is never installed.
    prefix,adapter = candidate.split(BADGE_MARK+'\n')
    require(sha(adapter.rstrip().encode())==BADGE_ADAPTER_323,'323 角标适配器摘要不符')
    lines = Path(__file__).with_name('bot-badges.js').read_text().splitlines()
    legacy = '\n'.join(line.strip() for line in lines if not line.strip().startswith('//'))
    legacy = re.sub(r'const keys = Object.keys[^\n]*\nconst data = [^\n]*',
                    "const data = state?.['local.mission-board']?.['bot-replies']",legacy)
    prior = prefix+BADGE_MARK+'\n'+legacy+'\n'
    return sha((prior+' '*(len(candidate.encode())-len(prior.encode()))).encode())


def badge_plan(source, release=BADGE_RELEASE):
    """Rebuild the exact factory module before computing the equal-length patch."""
    require(release in (BADGE_RELEASE,BADGE_RELEASE_324), 'Bot 角标版本未经核验')
    first,rest = source.split('\n',1)
    selector = 'function xve(e){let t=ba(e.hostId)?.needsYou?.counts;return t?t[e.id]??0:null}'
    if release==BADGE_RELEASE_324:
        selector = 'function kve(e){let t=ka(e.hostId)?.needsYou?.counts;return t?t[e.id]??0:null}'
    display = selector.replace('t[e.id]??0','boardCount(e,t[e.id]??0)')
    # Folder counters use a per-Bot subscription. A newer question can change
    # othersLast while preserving the same count, so invalidate those keys too.
    anchor = 'if(r!==t.pairedServerAskBotIds)'
    refresh = ('if(boardReplies?.length&&n?.othersLast!==t.needsYou?.othersLast)'
               'for(let [h,b]of boardReplies)h===e&&i(b);')
    if BADGE_MARK in rest:
        require(first.startswith(DEPS) and first.endswith(BADGE_END+DEPS_END),
                'Bot 角标依赖表结构已变更')
        names = json.loads(first[len(DEPS):-len(BADGE_END+DEPS_END)])
        require(isinstance(names,str),'Bot 角标依赖表格式异常')
        paths = ['./'+p+'.js' for p in names.split('|')]
        first = DEPS+json.dumps(paths,separators=(',',':'))+DEPS_END
        rest = rest.split(BADGE_MARK,1)[0].replace(display,selector).replace(refresh+anchor,anchor)
    base = first+'\n'+rest
    require(sha(base.encode())==release[3], 'Bot 角标原始资源摘要不符')
    paths = dependency_table(first)
    require(all(p.endswith('.js') for p in paths) and rest.count(selector)==rest.count(anchor)==1,
            'Bot 角标读取位置不兼容')
    names = '|'.join(p[2:-3] for p in paths)
    require(['./'+p+'.js' for p in names.split('|')]==paths,'Bot 角标依赖表还原失败')
    packed = DEPS+json.dumps(names)+BADGE_END+DEPS_END
    lines = Path(__file__).with_name('bot-badges.js').read_text().splitlines()
    payload = '\n'.join(line.strip() for line in lines if not line.strip().startswith('//'))
    # Keep readable names in source. The ASAR slot has only 30 spare bytes
    # in the old build. Bind all globals in one pass to avoid aliasing.
    bindings = {'boardUntil':'mbEnd', 'boardTimer':'mbTimer',
                'boardSeen':'mbSeen', 'boardUpdate':'mbPush'}
    if release==BADGE_RELEASE_324:
        bindings.update({'Sve':'Ave', 'ma':'Ca', 'aa':'ma', 'g0e':'w0e'})
    payload = re.sub(r'\b('+'|'.join(bindings)+r')\b', lambda m:bindings[m[0]], payload)
    payload = re.sub(r' *(===|=>|&&|\|\||=|,) *',r'\1',payload)
    body = rest.replace(selector,display).replace(anchor,refresh+anchor)
    candidate = packed+'\n'+body+BADGE_MARK+'\n'+payload+'\n'
    padding = len(base.encode())-len(candidate.encode())
    require(padding>=0, 'Bot 角标字节预算不足')
    patched = candidate+' '*padding
    require(source in (base,patched) or sha(source.encode()) in (BADGE_RELEASE[4],LEGACY_BADGE_324),
            '已有 Bot 角标补丁内容不匹配')
    return base,patched


def archive_renderer(archive):
    with archive.open('rb') as handle:
        header = handle.read(16)
        require(len(header)==16, 'ASAR 头缺失')
        size,block,payload,length = struct.unpack('<4I',header)
        require(size==4 and block==payload+4 and 0<=payload-length-4<=3 and
                0<length<=32*1024*1024, 'ASAR 头格式异常')
        raw = handle.read(length)
        require(len(raw)==length, 'ASAR 头不完整')
        return json.loads(raw)['files']['out']['files']['renderer']['files']


def verify_entry(entry,data,allow_grouping=False):
    require(entry.get('unpacked') is True and 'link' not in entry and
            entry.get('size')==len(data), 'ASAR 记录长度或资源类型不匹配')
    manifest = entry.get('integrity',{})
    require(manifest.get('algorithm')=='SHA256', 'ASAR 摘要格式不支持')
    # Recognize the existing single-byte host grouping preference only.
    # Use the factory bytes only to check the signature on an isolated copy.
    if allow_grouping and data.count(b'preferProjectGrouping:!1')==1 and sha(data)!=manifest.get('hash'):
        data = data.replace(b'preferProjectGrouping:!1',b'preferProjectGrouping:!0')
    require(sha(data)==manifest.get('hash'), '与 ASAR 原始资源不符，拒绝覆盖')
    return data


def identity(path):
    st = path.lstat()
    require(stat.S_ISREG(st.st_mode) and st.st_nlink == 1, '资源不是独立的常规文件')
    return (st.st_dev,st.st_ino,st.st_mtime_ns,st.st_size,st.st_mode)


def locate(app):
    contents = app/'Contents'
    info = contents/'Info.plist'
    context = [(info,identity(info))]
    plist = plistlib.loads(info.read_bytes())
    version = plist['CFBundleShortVersionString']
    require(plist['CFBundleIdentifier']=='com.stablyai.orca' and
            re.fullmatch(r'\d+\.\d+\.\d+',version), '无法确认 Orca 版本或应用标识')
    require(version.startswith('1.4.') and int(version.split('.')[2]) >= 323,
            '当前 Orca 版本需重新验证加载链路')
    framework = contents/'Frameworks/Electron Framework.framework/Resources/Info.plist'
    context.append((framework,identity(framework)))
    require(plistlib.loads(framework.read_bytes())['CFBundleVersion']==RUNTIME,
            'Electron 版本需重新验证加载链路')
    root = contents/'Resources/app.asar.unpacked/out/renderer'
    archive = contents/'Resources/app.asar'
    context.append((archive,identity(archive)))
    renderer = archive_renderer(archive)
    index = root/'index.html'
    assets = root/'assets'
    require(assets.resolve() == assets.absolute() and not index.is_symlink(), '应用资源路径已改变')
    context.append((index,identity(index)))
    index_bytes = index.read_bytes()
    verify_entry(renderer['index.html'],index_bytes)
    html = index_bytes.decode()
    candidates = []
    statuses = []
    for file in assets.glob('*.js'):
        require(not file.is_symlink(), '渲染目录包含链接')
        raw = file.read_bytes()
        if b'appRail.navigationLabel' in raw and b'appRail.more' in raw:
            candidates.append(file)
        if b'"data-plugin-status-bar-group":\x60left\x60' in raw and b'onStatusBarChanged' in raw:
            statuses.append(file)
    require(len(candidates)==1 and len(statuses)==1, '主活动栏或状态栏模块不唯一')
    target, status = candidates[0],statuses[0]
    context.append((status,identity(status)))
    entries = renderer['assets']['files']
    require(target.name in entries and status.name in entries,'ASAR 未登记活动栏或状态栏文件')
    verify_entry(entries[status.name],status.read_bytes())
    require(html.count('./assets/'+target.name+'"')==1, '入口未唯一引用活动栏模块')
    original_id = identity(target)
    original = target.read_bytes()
    require(len(original)==entries[target.name].get('size'), 'ASAR 长度不匹配，脚本可能截断')
    base,patched = plan(original.decode(), allow_reads=version in ('1.4.324','1.4.326'))
    if 'async function pollBoardNavigation(' in patched:
        require(version=='1.4.326' and target.name=='App-DM-Zh-lH.js', '跳转模块版本不匹配')
        for name in NAV_MODULES_326:
            dependency = assets/name
            context.insert(-1,(dependency,identity(dependency)))
            verify_entry(entries[name],dependency.read_bytes())
    if 'async function syncBoardReads(' in patched:
        provider = assets/BADGE_FILE_324
        context.insert(-1,(provider,identity(provider)))
        require(version=='1.4.324' and target.name=='App-B2mvEcb7.js' and
                sha(provider.read_bytes()) in (*BADGE_RELEASE_324[3:],LEGACY_BADGE_324),
                '原生已读模块尚未核验')
        worktrees = assets/WORKTREE_FILE_324
        context.insert(-1,(worktrees,identity(worktrees)))
        verify_entry(entries[worktrees.name],worktrees.read_bytes(),allow_grouping=True)
    verify_entry(entries[target.name],base.encode(),allow_grouping=True)
    require(len(patched.encode())==len(original), '候选脚本长度变化')
    require(original_id == identity(target), '读取时客户端已变化')
    require(b'./'+status.name.encode() in original and
            re.search(rb'"aria-label":\w+\.text\?\x60\$\{\w+\.text\}, \$\{\w+\}',status.read_bytes()),
            '状态栏入口格式不兼容')
    require(all(identity(p)==fingerprint for p,fingerprint in context),'读取时应用版本已改变')
    return version,target,original_id,original,context,base.encode(),patched.encode()


def release_key(record):
    version,target,_,_,_,base,patched = record
    resources = target.parents[4]
    framework = resources.parent/'Frameworks/Electron Framework.framework/Resources/Info.plist'
    runtime = plistlib.loads(framework.read_bytes())['CFBundleVersion']
    digest = badge_323_digest(patched.decode()) if target.name==BADGE_FILE else sha(patched)
    return (version,runtime,sha((resources/'app.asar').read_bytes()),sha(base),digest)


def locate_badges(app):
    rail = locate(app)
    version,entry,entry_id,_,context,_,_ = rail
    key = release_key(rail)
    if key in (BADGE_RAIL_324,BADGE_GROUPED_324):
        filename,release = BADGE_FILE_324,BADGE_RELEASE_324
    else:
        require(key in (AIR_TRIAL,PRO_GROUPED),'活动栏或应用版本未经核验')
        filename,release = BADGE_FILE,BADGE_RELEASE
    target = entry.with_name(filename)
    file_id = identity(target)
    raw = target.read_bytes()
    base,patched = badge_plan(raw.decode(),release)
    manifest = archive_renderer(entry.parents[4]/'app.asar')['assets']['files']
    verify_entry(manifest[filename],base.encode())
    require(len(raw)==len(patched.encode())==len(base.encode()),'Bot 角标脚本长度异常')
    context = [*context,(entry,entry_id)]
    require(identity(target)==file_id and all(identity(p)==f for p,f in context),
            '读取 Bot 角标资源时应用已变化')
    # 324 also validates this provider as a dependency of the read bridge.
    # During the swap it is the target, checked separately before and after.
    context = [(p,f) for p,f in context if p!=target]
    record = version,target,file_id,raw,context,base.encode(),patched.encode()
    require(release_key(record)==release,'Bot 角标候选摘要未验证')
    return record


def swap(dirfd, first, second):
    # macOS atomically exchanges both names. Keep the displaced original
    # until verification completes, including a competing writer's version.
    rename = ctypes.CDLL(None,use_errno=True).renameatx_np
    if rename(dirfd,os.fsencode(first),dirfd,os.fsencode(second),2) != 0:
        raise OSError(ctypes.get_errno(),'原子交换失败')


def read_at(directory,name):
    with os.fdopen(os.open(name,os.O_RDONLY|os.O_NOFOLLOW,dir_fd=directory),'rb') as handle:
        return handle.read()


def matches_mac(model,name):
    def read(*args):
        return subprocess.check_output(args,text=True,timeout=3).strip()
    return (read('/usr/sbin/sysctl','-n','hw.model')==model and
            read('/usr/sbin/scutil','--get','LocalHostName')==name)


def home_air():
    return matches_mac(os.environ.get('BOARD_TRIAL_MODEL',''),os.environ.get('BOARD_TRIAL_HOST',''))


def verify_upgrade(record, *, check_badges=False):
    """Prove this candidate against the current archive before authorizing a write."""
    key = release_key(record)
    if key[0] == AIR_TRIAL[0]:
        return None
    version, target, _, _, _, base, patched = record
    badge = None
    if check_badges or (version==BADGE_RELEASE_324[0] and
                        sha(target.with_name(BADGE_FILE_324).read_bytes()) in
                        (BADGE_RELEASE_324[4],LEGACY_BADGE_324)):
        badge = locate_badges(target.parents[6])
    resources = target.parents[4]
    here = Path(__file__).resolve().parent
    electron = QA/'node_modules/electron/dist/Electron.app/Contents/MacOS/Electron'
    require(QA.resolve() == QA and electron.is_file(), '未找到隔离验证环境')
    with tempfile.TemporaryDirectory(dir=QA, prefix='upgrade-') as temp:
        root = Path(temp)
        trial_app = root/'Orca.app'
        copy = trial_app/'Contents/Resources'
        out = copy/'app.asar.unpacked/out'
        trial = out/'renderer/assets'/target.name
        if target.parents[6] == APP:
            # Validate the factory signature on an isolated clone. plan() already
            # required the exact old or new payload, including all padding.
            subprocess.run(['/bin/cp','-cR',APP,trial_app],check=True,timeout=15)
            require(trial.read_bytes()==record[3], '复制时活动栏已更新')
            entries = archive_renderer(copy/'app.asar')['assets']['files']
            trial.write_bytes(verify_entry(entries[target.name],base,allow_grouping=True))
            # Pro uses a one-byte grouping preference in both modules. Restore
            # it on the copy immediately after the factory signature check.
            worktrees = None
            if version==BADGE_RAIL_324[0]:
                worktrees = trial.with_name(WORKTREE_FILE_324)
                grouped = worktrees.read_bytes()
                worktrees.write_bytes(verify_entry(entries[worktrees.name],grouped,allow_grouping=True))
            if badge:
                provider = trial.with_name(badge[1].name)
                require(provider.read_bytes()==badge[3], '复制时 Bot 角标已更新')
                provider.write_bytes(badge[5])
            signature = subprocess.run(['/usr/bin/codesign', '--verify', '--strict',
                                        '-R=anchor apple generic and identifier "com.stablyai.orca" '
                                        'and certificate leaf[subject.OU] = "6CX3WHS9HZ"', trial_app],
                                       capture_output=True, timeout=10)
            require(signature.returncode == 0, 'Orca 原始应用签名校验失败')
            if worktrees:
                worktrees.write_bytes(grouped)
        else:
            out.mkdir(parents=True)
            shutil.copyfile(resources/'app.asar', copy/'app.asar')
            subprocess.run(['/bin/cp', '-cR', resources/'app.asar.unpacked/out/renderer', out],
                           check=True, timeout=15)
            require(trial.read_bytes()==record[3], '复制时活动栏已更新')
        require(sha((copy/'app.asar').read_bytes()) == key[2], '隔离归档与当前版本不一致')
        (root/'baseline.js').write_bytes(base)
        trial.write_bytes(patched)
        if badge:
            (root/'badge-base.js').write_bytes(badge[5])
            trial.with_name(badge[1].name).write_bytes(badge[6])
        env = dict(os.environ, BOARD_TEST_DIR=temp, BOARD_QA_ROOT=str(QA))
        env.pop('ELECTRON_RUN_AS_NODE', None)
        node = dict(env, ELECTRON_RUN_AS_NODE='1')
        graph = [electron, '--experimental-vm-modules', here/'test_graph.cjs']

        def run(args, environment, label):
            result = subprocess.run(args, env=environment, capture_output=True, timeout=20)
            require(result.returncode == 0, label+'失败')
            if __name__ == '__main__' and 'verify' in sys.argv:
                print(result.stdout.decode().strip(), file=sys.stderr)
            return result.stdout

        run([*graph, 'collect'], node, '入口模块分析')
        output = run([electron, '--no-startup-window', '--disable-background-networking',
                      '--user-data-dir='+str(root/'profile'), here/'test_loader.cjs'],
                     env, 'Electron 隔离加载')
        reads = [json.loads(line) for line in output.splitlines() if line.startswith(b'{')]
        require(len(reads) == 2 and reads[0] == reads[1] and reads[0]['sha256'] == key[4] and
                reads[0]['electron'] == key[1] and reads[0]['name'] == target.name and
                (root/'received'/target.name).read_bytes() == patched, '复读脚本不一致')
        run(graph, node, '入口静态链接')
        run([NODE, here/'test_entry.cjs'], env, '活动栏结构和点击回归验证')
        if b'async function syncBoardReads(' in patched:
            run([NODE, here/'test_native.cjs'], env, '原生已读双向回放')
        if badge:
            require((root/'received'/badge[1].name).read_bytes()==badge[6], 'Bot 角标文件加载不一致')
            run([NODE, here/'test_badge.cjs'], env, '原生 Bot 角标回放')
    return key


def require_live_action(key,mode,verified=None):
    if key in (BADGE_RELEASE,BADGE_RELEASE_324):
        require(mode=='badges-remove' or (mode=='badges-trial' and home_air()) or
                (mode=='badges-install' and matches_mac(os.environ.get('BOARD_INSTALL_MODEL',''),os.environ.get('BOARD_INSTALL_HOST',''))),
                '原生角标操作与已核验的目标机器不匹配')
    elif mode in ('enable','revert'):
        require(key in APPROVED_RELEASES, '客户端不在已验证版本内')
    elif mode=='startup':
        require(key in APPROVED_RELEASES or key == verified,'此客户端与隔离验证结果不符')
    elif mode=='remove' and (key in APPROVED_RELEASES or key[0] != AIR_TRIAL[0]):
        return
    else:
        require(mode in ('trial','remove') and key==AIR_TRIAL and home_air(),
                '试装仅限已核验的试装主机和指定正式版资源')


def paused(backups):
    # Keep the old worker permanently blocked, even after a plugin downgrade.
    return (backups/'disabled-v2').exists() or (
        (backups/'disabled').exists() and not (backups/'enabled-v2').is_file())


def apply_change(record, output, backups, mode, hook=None, verified=None):
    version,target,file_id,original,context,base,patched = record
    if target.parents[6]==APP:
        expected = PANEL_BACKUPS if mode in ('enable','revert') else BACKUPS
        require(backups==expected and backups.resolve()==expected and
                output==(base if mode in ('remove','badges-remove','revert') else patched),
                '备份位置或写入目标异常')
        require_live_action(release_key(record),mode,verified)
    else:
        require_fixture(target,backups)
    require(output in (base,patched) and len(output)==len(original),'候选资源未通过长度检查')
    parent = backups/version
    parent.mkdir(mode=0o700,parents=True,exist_ok=True)
    folder = Path(tempfile.mkdtemp(prefix=sha(original)[:12]+'-',dir=parent))
    saved = folder/target.name
    shutil.copy2(target,saved)
    require(saved.read_bytes()==original,'备份校验失败')
    metadata = {'file':target.name,'version':version,'before':sha(original),'after':sha(output)}
    (folder/'change.json').write_text(json.dumps(metadata,indent=2))
    directory = os.open(target.parent,os.O_RDONLY|os.O_DIRECTORY)
    temp = None
    remove = False
    try:
        with tempfile.NamedTemporaryFile(dir=target.parent,prefix='.mission-board-',delete=False) as f:
            temp = Path(f.name).name
            remove = True
            f.write(output)
            os.fchmod(f.fileno(),stat.S_IMODE(file_id[-1]))
            f.flush()
            os.fsync(f.fileno())
        require(read_at(directory,temp)==output,'暂存校验失败')
        if hook:
            hook('before',target)
        require(output==base or not paused(backups), '已暂停活动栏恢复')
        require(all(identity(p)==fingerprint for p,fingerprint in context) and
                identity(target)==file_id and target.read_bytes()==original,
                '文件发生并发变化，已停止')
        swap(directory,temp,target.name)
        remove = False
        try:
            require(read_at(directory,temp)==original, '检测到并发修改，正在回滚')
            if hook:
                hook('after',target)
            require(read_at(directory,target.name)==output and target.read_bytes()==output and
                    all(identity(p)==fingerprint for p,fingerprint in context), '写后内容或版本变化')
        except BaseException:
            if read_at(directory,target.name)==output:
                swap(directory,temp,target.name)
                remove = True
            else:
                raise Incompatible('写后出现外部修改，已保留原件与备份')
            raise
        remove = True
    finally:
        if temp and remove:
            os.unlink(temp,dir_fd=directory)
        os.close(directory)
    return str(folder)


def require_fixture(*paths):
    require(not FIXTURES.is_symlink() and all(
        p.resolve()==p.absolute() and p.resolve().is_relative_to(FIXTURES)
        for p in paths), '只允许在项目内的隔离副本写入')


def panel_action(mode, expected=None, app=APP, backups=PANEL_BACKUPS):
    # Separate from the legacy upgrade utility. No trial builds or downloads.
    require(mode in ('audit','enable','revert'), '未知操作')
    if app==APP:
        require(backups==PANEL_BACKUPS and backups.resolve()==PANEL_BACKUPS, '备份位置异常')
    else:
        require_fixture(app,backups)

    def inspect():
        record = locate(app)
        key = release_key(record)
        require(key in APPROVED_RELEASES, '当前版本未适配')
        raw,base,patched = record[3],record[5],record[6]
        require(raw in (base,patched) or sha(raw) in LEGACY_RAIL, '未知的活动栏资源')
        check_module(patched)
        return record,dict(version=key[0],hash=sha(raw),
                           state='present' if raw==patched else 'available')
    record,info = inspect()
    if mode=='audit':
        return info
    require(expected==info['hash'] and (mode=='enable')==(info['state']=='available'),
            '活动栏状态已变化')
    backups.mkdir(mode=0o700,parents=True,exist_ok=True)
    with (backups/'rail.lock').open('a') as lock:
        fcntl.flock(lock,fcntl.LOCK_EX)
        record,current = inspect()
        require(current==info, '活动栏状态已变化')
        output = record[6] if mode=='enable' else record[5]
        check_module(output)
        apply_change(record,output,backups,mode)
        return dict(version=info['version'],hash=sha(output),
                    state='present' if mode=='enable' else 'available')


def restore(app=APP,backups=BACKUPS,mode='check',hook=None):
    verified = None
    if mode=='badges-check':
        version,file,_,raw,_,_,candidate = locate_badges(app)
        check_module(candidate)
        return {'version':version,'file':file.name,'hash':sha(raw),
                'state':'present' if raw==candidate else 'review-required'}
    if mode in ('check','startup','verify'):
        if paused(backups):
            return {'state':'disabled'}
        record = locate(app)
        version,file,_,original,_,base,patched = record
        check_module(patched)
        result = {'version':version,'file':file.name,'hash':sha(original)}
        key = release_key(record)
        if mode=='check':
            if original==patched:
                return dict(result,state='present')
            if key in APPROVED_RELEASES and sha(original) in LEGACY_RAIL:
                return dict(result,state='upgrade-available',candidate=key[4])
            return dict(result,state='review-required')
        if original==patched and (key[0]!=AIR_TRIAL[0] or key in APPROVED_RELEASES or
                                  (key==AIR_TRIAL and home_air())):
            return dict(result,state='present')
        if key not in APPROVED_RELEASES:
            verified = verify_upgrade(record)
            if verified != key:
                return dict(result,state='review-required')
        if mode=='verify':
            return dict(result,state='verified',candidate=key[4])
    badges = mode in ('badges-trial','badges-install','badges-remove')
    inspect = locate_badges if badges else locate
    removing = mode in ('remove','badges-remove')
    live = app==APP and backups==BACKUPS
    if live:
        require(backups.resolve()==BACKUPS,'备份路径异常')
        if mode!='startup':
            require_live_action(release_key(inspect(app)),mode)
    else:
        require_fixture(app,backups)
    require(badges or mode in ('install','remove','startup','trial'),'不支持此操作')
    if not removing and paused(backups):
        return {'state':'disabled'}
    backups.mkdir(mode=0o700,parents=True,exist_ok=True)
    with (backups/'rail.lock').open('a') as lock:
        fcntl.flock(lock,fcntl.LOCK_EX)
        if not removing and paused(backups):
            return {'state':'disabled'}
        record = inspect(app)
        if live or mode in ('trial','badges-trial'):
            require_live_action(release_key(record),mode,verified)
        elif mode=='startup':
            current = release_key(record)
            require(current in APPROVED_RELEASES or current==verified,'等待期间客户端已变化，需重新验收')
        version,file,_,original,_,base,patched = record
        output = base if removing else patched
        check_module(output)
        result = {'version':version,'file':file.name,'hash':sha(output)}
        if mode=='remove':
            (backups/'disabled-v2').touch(mode=0o600)
        if original != output:
            result['backup'] = apply_change(record,output,backups,mode,hook,verified)
        if removing:
            return dict(result,state='removed')
        return dict(result,state='present' if original==output else 'installed')


if __name__=='__main__':
    parser=argparse.ArgumentParser()
    parser.add_argument('mode',nargs='?',choices=['audit','enable','revert','check','verify','startup','trial','remove',
                        'badges-check','badges-trial','badges-install','badges-remove'],default='check')
    parser.add_argument('--expected')
    args=parser.parse_args()
    try:
        result = (panel_action(args.mode,args.expected) if args.mode in ('audit','enable','revert')
                  else restore(mode=args.mode))
        print(json.dumps(result,ensure_ascii=False))
    except Exception as error:
        reason = str(error) if isinstance(error,Incompatible) else type(error).__name__
        print(json.dumps({'state':'error','reason':reason},ensure_ascii=False))
        sys.exit(1)
