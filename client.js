window.__ModuleLoader__.load({ id: 'dsh-cup-relay-handoff', factory(require) {
  const R = require('react');
  const h = R.createElement;
  const ID = 'dsh-cup-relay-handoff';
  const legacyFields = ['done', 'remaining', 'next', 'branch', 'commit'];
  const emptySettings = () => ({ repo: '', author: '', readMinutes: 0, timeZone: 'system' });
  const zones = [...new Set(['Asia/Shanghai', 'UTC', ...Intl.supportedValuesOf('timeZone')])];
  const repository = /^[a-z\d](?:[a-z\d-]{0,38})\/[a-z\d_.-]{1,100}$/i;
  const sharedKey = /^[A-Za-z0-9_-]{43}$/;
  const outlineLimit = 10000;
  const minutes = n => Number.isInteger(n) && (n === 0 || (n >= 5 && n <= 1440));
  const text = v => typeof v === 'string' ? v : '';
  const list = v => Array.isArray(v) ? v : [];
  const date = v => text(v) || (typeof v === 'number' && Number.isFinite(new Date(v).getTime()) ? new Date(v).toISOString() : '');
  const newestFirst = (a, b) => (Date.parse(date(b.date)) || 0) - (Date.parse(date(a.date)) || 0);
  function displayDate(value, zone) {
    const instant = new Date(date(value));
    if (!Number.isFinite(instant.getTime())) return '';
    const parts = new Intl.DateTimeFormat('en-CA', {
      timeZone: zone && zone !== 'system' ? zone : undefined, year:'numeric', month:'2-digit', day:'2-digit',
      hour:'2-digit', minute:'2-digit', second:'2-digit', hourCycle:'h23', timeZoneName:'longOffset',
    }).formatToParts(instant);
    const p = Object.fromEntries(parts.map(({type,value})=>[type,value]));
    return `${p.year}-${p.month}-${p.day} ${p.hour}:${p.minute}:${p.second} ${p.timeZoneName.replace(/^GMT/,'UTC')}`;
  }
  const isNote = record => typeof record.body === 'string';
  const copySettings = ({ settings: s }) => ({ repo: text(s?.repo), author: text(s?.author),
    readMinutes: s?.readMinutes ?? 0, timeZone: s?.timeZone || 'system' });
  const dictionaries = {
    en: {
      title: 'Cup Relay handoff', intro: 'Hand off personal work between two computers.',
      history: 'History', settings: 'This device', refresh: 'Refresh cache', sync: 'Sync', syncHelp: 'Starts with the latest 3 handoffs. Sync to load older history.',
      syncing: 'Syncing…', syncStatus: 'Fetching handoffs from GitHub…',
      newHandoffs: 'New handoffs',
      project: 'Legacy project', note: 'Note',
       noRecords: 'No decrypted records yet.', records: 'Decrypted records', unreadable: 'Unreadable records',
       pageSize: 'Per page', historyPages: 'History pages', previousPage: 'Previous', nextPage: 'Next',
       lastCheck: 'Last synced', never: 'Not synced yet', configured: 'Ready', notConfigured: 'Set up a private repository and shared key',
      failed: 'The host did not confirm this operation. Check the device settings or refresh before trying again.',
      desktopOnly: 'Open Cup Relay in the local DeepSeek Harness desktop app.',
      checkFailed: 'Sync failed. Check your connection and repository access. Cached history is unchanged.',
      busy: 'Working…', initial: 'Loading local handoffs…', refreshed: 'Local history refreshed.', checked: 'History synced.', noNew: 'Synced. No new handoffs.',
      saved: 'Device settings saved.',
      authorization: 'Shared key', authInfo: 'Generate and save a key on the first device. On the other device, enter the same key and save. Keep the key private.',
       device: 'Device name', key: 'Enter an existing shared key', secretHelp: 'Leave blank to keep the saved key.',
       reveal: 'Use the saved key on a new device', revealQuestion: 'Show the saved key for 60 seconds? Stop screen sharing first. On the new device, save the same key and private repository in Cup Relay settings. Do not share the key in chat.', confirmReveal: 'Show saved key',
      generate: 'Generate and save a shared key', generated: 'Saved shared key', hideKey: 'Hide key',
      newKeyQuestion: 'Generate and save a shared key on this device?',
      replaceKeyQuestion: 'Replace the saved shared key with the key you entered? Older records will still require their original key.', replaceKey: 'Confirm key replacement',
      confirmKey: 'Confirm new key', keySaved: 'New shared key saved. Keep a private copy before hiding it.',
      checkAuth: 'Check GitHub access', githubReady: 'GitHub access verified', githubUnknown: 'GitHub access not verified',
      githubHelp: 'Checks the saved repository using this device’s GitHub CLI sign-in.', githubFailed: 'Could not verify GitHub access. Check your local GitHub CLI sign-in and repository permissions.',
      relaySettings: 'Handoff settings', repo: 'Private handoff repository',
      repoHelp: 'Use the URL or owner/repo of a private GitHub repository. Use the same repository on both devices.',
      invalidRepo: 'Enter a private GitHub repository as owner/repo.',
      changeRepoQuestion: 'Switch the handoff repository on this device? Local history will be cleared. Records in the old repository will not be moved.',
      confirmRepo: 'Confirm repository change',
      authorHelp: 'The signature stored on this device. Existing records keep their original signatures.',
      timeZone: 'Time zone', systemZone: 'Follow system', chinaZone: 'China standard time (Asia/Shanghai)',
      invalidAuthor: 'Enter a signature for this device.',
      timer: 'Automatic checks',
      timerHelp: 'Use 0 to turn automatic checks off, or set an interval of 5–1440 minutes.',
      readMinutes: 'Check interval (minutes)', save: 'Save device settings',
      invalidSettings: 'Check the interval. A shared key must be 43 base64url characters.',
      outline: 'Collaboration outline', outlineInvite: 'This repository has no collaboration outline yet.',
      createOutline: 'Create outline',
      editOutline: 'Edit outline', reloadOutline: 'Load latest version', publishOutline: 'Publish outline',
      outlineBody: 'Outline text', outlineHelp: 'Use plain text for personal work. Omit company information, credentials, memory and chat transcripts.',
      outlineUnavailable: 'Could not load the outline. Check the connection, access and shared key.',
      outlineInvalid: 'Enter 1–10,000 characters of plain text without credentials.',
      outlinePublished: 'Collaboration outline published.',
      outlinePublishFailed: 'Publication was not confirmed. Your draft is still here. Load the latest version before trying again.',
      outlineConflict: 'The outline has changed. Your draft is still here. Load and review the latest version before trying again.',
      outlineLatest: 'Latest published version', outlineDeleted: 'The outline no longer exists in the repository.',
      outlineRebase: 'Use this version as the editing base', outlineRecreate: 'Use an empty editing base',
      outlineBaseChanged: 'Editing base updated. Review and merge your draft before publishing.',
      cancel: 'Cancel',
      author: 'Signature', done: 'Completed', remaining: 'Remaining', next: 'Next step', branch: 'Branch', commit: 'Commit',
      date: 'Date', missing: 'Not specified',
    },
    zh: {
      title: '续杯交接', intro: '在两台电脑之间交接个人工作。',
      history: '历史记录', settings: '本机设置', refresh: '刷新本地缓存', sync: '同步', syncHelp: '首次只载入最新 3 条，点「同步」查看更早记录。',
      syncing: '同步中…', syncStatus: '正在从 GitHub 拉取交接…',
      newHandoffs: '有新交接',
      project: '旧记录项目', note: '便签',
       noRecords: '暂无已解密的记录。', records: '已解密记录', unreadable: '无法读取的记录',
       pageSize: '每页条数', historyPages: '历史记录分页', previousPage: '上一页', nextPage: '下一页',
       lastCheck: '上次同步', never: '尚未同步', configured: '已配置', notConfigured: '请配置私有仓库和共享密钥',
      failed: '本机服务未确认操作结果。请检查本机设置，或先刷新状态再重试。',
      desktopOnly: '请在本机 DeepSeek Harness 桌面端打开续杯交接。',
      checkFailed: '未能同步，请检查网络和仓库权限。已有本地记录不受影响。',
      busy: '处理中…', initial: '正在读取本地交接记录…', refreshed: '本地记录已刷新。', checked: '交接历史已同步。', noNew: '同步完成，没有新交接。',
      saved: '本机设置已保存。',
      authorization: '共享密钥', authInfo: '在第一台设备生成并保存密钥，再到另一台设备输入同一密钥并保存。请妥善保管密钥。',
       device: '设备名称', key: '输入已有共享密钥', secretHelp: '留空保留已保存的密钥。',
       reveal: '给新设备使用现有密钥', revealQuestion: '在此屏幕上显示原密钥 60 秒？请先结束屏幕共享。到新设备的续杯设置里保存同一把密钥和同一个私库，不要把密钥发到聊天里。', confirmReveal: '确认显示原密钥',
      generate: '生成并保存共享密钥', generated: '已保存的共享密钥', hideKey: '隐藏密钥',
      newKeyQuestion: '在本机生成并保存共享密钥？',
      replaceKeyQuestion: '用刚输入的密钥替换已保存的共享密钥？旧记录仍需用原密钥读取。', replaceKey: '确认替换密钥',
      confirmKey: '确认生成', keySaved: '新共享密钥已保存，请在隐藏前妥善留存。',
      checkAuth: '检查 GitHub 访问', githubReady: 'GitHub 访问已验证', githubUnknown: 'GitHub 访问未验证',
      githubHelp: '使用本机 GitHub CLI 的登录状态，检查已保存的仓库。', githubFailed: '无法验证 GitHub 访问，请检查本机 GitHub CLI 登录和仓库权限。',
      relaySettings: '交接设置', repo: '私有交接仓库',
      repoHelp: '填 GitHub 私有仓库的地址或 owner/repo，两台电脑填同一个。',
      invalidRepo: '请输入私有 GitHub 仓库，格式为 owner/repo。',
      changeRepoQuestion: '切换本机的交接仓库？本机历史缓存会清空，旧仓库中的记录不会迁移。',
      confirmRepo: '确认切换仓库',
      authorHelp: '保存在本机的署名，不影响历史记录中的署名。',
      timeZone: '时区', systemZone: '跟随系统', chinaZone: '北京时间（Asia/Shanghai）',
      invalidAuthor: '请输入本机署名。',
      timer: '自动检查',
      timerHelp: '填 0 关闭自动检查；启用时填写 5–1440 分钟。',
      readMinutes: '检查间隔（分钟）', save: '保存本机设置',
      invalidSettings: '请检查定时间隔。共享密钥须为 43 位 base64url 字符。',
      outline: '协作总纲', outlineInvite: '这个仓库还没有协作总纲。',
      createOutline: '创建总纲',
      editOutline: '编辑总纲', reloadOutline: '加载最新版本', publishOutline: '发布总纲',
      outlineBody: '总纲正文', outlineHelp: '仅用纯文本记录个人工作，请勿填写公司信息、凭据、记忆或聊天记录。',
      outlineUnavailable: '无法读取协作总纲，请检查网络、权限和共享密钥。',
      outlineInvalid: '请输入 1–10,000 字的纯文本，不要包含凭据。',
      outlinePublished: '协作总纲已发布。',
      outlinePublishFailed: '未能确认发布，草稿仍保留。请先加载最新版本再重试。',
      outlineConflict: '总纲已有变动，草稿仍保留。请加载并核对最新版本后再试。',
      outlineLatest: '最新已发布版本', outlineDeleted: '仓库中已没有协作总纲。',
      outlineRebase: '用此版本作为编辑基线', outlineRecreate: '用空白版本作为编辑基线',
      outlineBaseChanged: '已更新编辑基线；请核对并合并草稿后再发布。',
      cancel: '取消',
      author: '署名', done: '已完成', remaining: '待处理', next: '下一步', branch: '分支', commit: '提交',
      date: '日期', missing: '未填写',
    },
  };
  const css = `
    .cup-handoff{height:100%;min-height:0;min-width:0;overflow:auto;box-sizing:border-box;color:var(--dsw-alias-label-primary);background:var(--dsw-alias-bg-base)}
     .cup-handoff *{box-sizing:border-box}.cup-handoff .cup-inner{max-width:1000px;margin:0 auto;padding:clamp(16px,4vw,44px)}
     .cup-handoff h1,.cup-handoff h2,.cup-handoff p{margin:0;overflow-wrap:anywhere}.cup-handoff h1{font-size:22px;font-weight:650;line-height:1.25}.cup-handoff h2{font-size:15px}
     .cup-handoff .cup-muted{color:var(--dsw-alias-label-secondary);line-height:1.55}
     .cup-handoff .cup-head{display:flex;align-items:center;gap:12px;padding:clamp(14px,2vw,20px);border:1px solid var(--dsw-alias-border-l1);border-radius:14px;background:var(--dsw-alias-bg-layer-1)}
     .cup-handoff .cup-head-icon{display:grid;place-items:center;flex:none;width:40px;height:40px;border-radius:10px;background:var(--dsw-alias-bg-layer-2);color:var(--dsw-alias-brand-primary)}
     .cup-handoff .cup-title{min-width:0;display:grid;gap:5px}.cup-handoff .cup-state{font-size:12px;padding:4px 8px;border-radius:999px;background:var(--dsw-alias-bg-layer-2)}
    .cup-handoff .cup-stack{display:grid;gap:12px}.cup-handoff .cup-row{display:flex;align-items:center;flex-wrap:wrap;gap:8px;min-width:0}
     .cup-handoff .cup-nav{margin:20px 0 16px;border-bottom:1px solid var(--dsw-alias-border-l1);gap:16px}
     .cup-handoff .cup-nav button{border:0;border-radius:0;border-bottom:2px solid transparent;background:transparent;padding:8px 3px;color:var(--dsw-alias-label-secondary)}
     .cup-handoff .cup-nav button[aria-current="page"]{border-bottom-color:var(--dsw-alias-brand-primary);color:var(--dsw-alias-label-primary);font-weight:650}
    .cup-handoff .cup-card{padding:16px;border:1px solid var(--dsw-alias-border-l1);border-radius:12px;background:var(--dsw-alias-bg-layer-1);min-width:0}
    .cup-handoff .cup-field{display:grid;gap:4px;min-width:0}
    .cup-handoff button,.cup-handoff input,.cup-handoff select,.cup-handoff textarea{font:inherit;color:inherit;min-height:34px;padding:6px 10px;border:1px solid var(--dsw-alias-border-l2);border-radius:7px;background:var(--dsw-alias-bg-layer-2)}
    .cup-handoff input,.cup-handoff select,.cup-handoff textarea{width:100%;min-width:0}
    .cup-handoff textarea{min-height:12em;resize:vertical}
    .cup-handoff details[open].cup-timers>div{margin-top:12px}
    .cup-handoff button{cursor:pointer}.cup-handoff button:disabled{opacity:.55;cursor:default}
     .cup-handoff button:hover:not(:disabled),.cup-handoff button.cup-accent,.cup-handoff [aria-current="page"]{border-color:var(--dsw-alias-brand-primary)}
     .cup-handoff button.cup-accent{font-weight:650}
    .cup-handoff :focus-visible{outline:2px solid var(--dsw-alias-brand-primary);outline-offset:2px}
    .cup-handoff progress{width:100%;height:4px;accent-color:var(--dsw-alias-brand-primary)}.cup-handoff .cup-error{color:var(--dsw-alias-state-error-primary)}
    .cup-handoff summary{cursor:pointer;overflow-wrap:anywhere}.cup-handoff dl{margin:10px 0 0;display:grid;gap:10px}
     .cup-handoff .cup-body{margin-top:10px;white-space:pre-wrap;line-height:1.7}
     .cup-handoff .cup-record{padding:0;overflow:hidden}.cup-handoff .cup-record summary{padding:13px 16px;list-style:none;display:flex;align-items:center;gap:10px}
     .cup-handoff .cup-record summary::-webkit-details-marker{display:none}.cup-handoff .cup-record summary::after{content:'';flex:none;width:6px;height:6px;margin:auto 3px auto auto;border:solid currentColor;border-width:0 1.5px 1.5px 0;transform:rotate(-45deg)}
     .cup-handoff .cup-record[open] summary::after{transform:rotate(45deg)}.cup-handoff .cup-record summary:hover{background:var(--dsw-alias-bg-layer-2)}
     .cup-handoff .cup-record summary:focus-visible{outline-offset:-2px}.cup-handoff .cup-record-meta{display:grid;gap:3px;min-width:0}.cup-handoff .cup-record-meta time{font-size:12px;line-height:1.4}
     .cup-handoff .cup-record-detail{border-top:1px solid var(--dsw-alias-border-l1);padding:0 16px 16px}
     .cup-handoff .cup-toolbar{display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:10px}
     .cup-handoff .cup-sync-heading{display:grid;gap:4px}.cup-handoff .cup-sync-meta{font-size:12px}
     .cup-handoff .cup-sync{display:inline-flex;align-items:center;justify-content:center;gap:6px;min-inline-size:7em;white-space:nowrap}
     .cup-handoff .cup-syncing:disabled{opacity:1;cursor:progress}
     .cup-handoff .cup-sync-badge{font-size:11px;line-height:1.4;padding:2px 6px;border-radius:999px;background:var(--dsw-alias-bg-layer-1);border:1px solid var(--dsw-alias-brand-primary);color:var(--dsw-alias-label-primary)}
     .cup-handoff .cup-spinner{flex:none;animation:cup-relay-sync-spin .8s linear infinite}
     @keyframes cup-relay-sync-spin{to{transform:rotate(360deg)}}
     @media(prefers-reduced-motion:reduce){.cup-handoff .cup-spinner{animation:none}}
     .cup-handoff .cup-pagination{justify-content:space-between}.cup-handoff .cup-pagination select{width:auto}.cup-handoff .cup-pagination label{display:flex;align-items:center;gap:6px}
     .cup-handoff .cup-pagination [aria-current="page"]{border-color:var(--dsw-alias-brand-primary);font-weight:650}
    .cup-handoff dt{color:var(--dsw-alias-label-secondary)}.cup-handoff dd{margin:2px 0 0;white-space:pre-wrap;overflow-wrap:anywhere}
  `;

  async function rpc(method, args, signal) {
    const response = await fetch('/cup-relay-handoff/rpc', { method: 'POST', cache: 'no-store', credentials: 'same-origin', redirect: 'error', signal,
      headers: { 'Content-Type': 'application/json', Accept: 'application/json' }, body: JSON.stringify({ method, args }) });
    if (response.status === 401 || response.status === 403) throw new Error('desktopOnly');
    if (!response.headers.get('content-type')?.includes('application/json')) throw new Error('handoff transport');
    const result = await response.json();
    if (response.status === 400 && result?.ok === false && typeof result.error === 'string' && result.error.length <= 200) {
      // The Desktop bridge permits only known public validation messages here.
      throw Object.assign(new Error('handoff result'), { publicMessage: result.error });
    }
    if (!response.ok || result?.ok !== true || !result.value || typeof result.value !== 'object') throw new Error('handoff result');
    return result.value;
  }
   function Cup({ size = 30 }) {
     return h('svg', { width: size, height: size, viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', strokeWidth: 1.8,
      strokeLinecap: 'round', strokeLinejoin: 'round', 'aria-hidden': true, focusable: 'false' },
       h('path', { d: 'M3 8.5h14v6a4.5 4.5 0 0 1-4.5 4.5h-5A4.5 4.5 0 0 1 3 14.5Z' }),
       h('path', { d: 'M17 10h1.4a3.1 3.1 0 0 1 0 6.2h-1.7M2 22h17M8 5.5V2M12.5 5.5V2' }));
  }

  function Page({ t }) {
    const [view, setView] = R.useState('history');
    const [status, setStatus] = R.useState(null);
    const [history, setHistory] = R.useState(null);
    const [requestedPage, setPage] = R.useState(1);
    const [pageSize, setPageSize] = R.useState(3);
    const [settings, setSettings] = R.useState(emptySettings);
    const [confirmSettings, setConfirmSettings] = R.useState('');
    const [generated, setGenerated] = R.useState('');
    const [busy, setBusy] = R.useState(false);
    const [syncing, setSyncing] = R.useState(false);
    const [notice, setNotice] = R.useState(null);
    const [outline, setOutline] = R.useState(null);
    const [draft, setDraft] = R.useState(null);
    const active = R.useRef(null);
    const revealing = R.useRef(false);
    const background = R.useRef(null);
    const keyInput = R.useRef(null);
    const displayEpoch = R.useRef(0);
    const probedOutline = R.useRef('');
    const announce = (key, error = false, detail = '') => setNotice({ key, error, detail });
    const hideSecret = () => {
      displayEpoch.current++;
      setGenerated('');
    };
    const clearSecrets = () => {
      hideSecret();
      if (keyInput.current) keyInput.current.value = '';
    };
    R.useEffect(() => {
      const hideOnLeave = () => {
        hideSecret();
        setConfirmSettings(current => current === 'reveal' ? '' : current);
      };
      const onVisibility = () => { if (document.visibilityState !== 'visible') hideOnLeave(); };
      document.addEventListener('visibilitychange', onVisibility);
      window.addEventListener('blur', hideOnLeave);
      window.addEventListener('pagehide', hideOnLeave);
      return () => {
        document.removeEventListener('visibilitychange', onVisibility);
        window.removeEventListener('blur', hideOnLeave);
        window.removeEventListener('pagehide', hideOnLeave);
      };
    }, []);
    R.useEffect(() => {
      if (!generated) return;
      const timer = setTimeout(hideSecret, 60_000);
      return () => clearTimeout(timer);
    }, [generated]);
    async function run(task, success, clearNotice = true, sync = false) {
      if (active.current) return;
      background.current?.abort();
      const controller = new AbortController();
      active.current = controller;
      if (clearNotice) setNotice(null);
      setBusy(true);
      setSyncing(sync);
      try {
        const apply = await task((method, args = {}) => rpc(method, args, controller.signal));
        if (!controller.signal.aborted) { if (success) announce(success); apply?.(); }
      } catch (error) {
        if (!controller.signal.aborted) announce(error?.message === 'desktopOnly' ? 'desktopOnly' : 'failed', true, error?.publicMessage);
      } finally {
        if (active.current === controller) { active.current = null; setBusy(false); setSyncing(false); }
      }
    }
    const load = (method, reset, success) => run(async call => {
      let records;
      let detail;
      try {
        records = await call(method);
        if (!Array.isArray(records.records)) throw new Error('handoff history shape');
      } catch (error) {
        if (error?.message === 'desktopOnly') throw error;
        detail = error?.publicMessage;
        records = null;
      }
      let nextStatus;
      try { nextStatus = await call('status'); }
      catch (error) { if (method !== 'check') throw error; }
      return () => {
        if (nextStatus) {
          setStatus(nextStatus);
          if (reset) setSettings(copySettings(nextStatus));
        }
        if (records) {
          setHistory(records);
          if (method === 'check') setPage(1);
        }
        if (method === 'check' && !records) announce('checkFailed', true, detail);
        else if (!records) announce('failed', true, detail);
        else if (method === 'check' && history && !records.unreadable &&
          records.records.every(record => list(history.records).some(previous => previous.id === record.id))) announce('noNew');
        else if (success) announce(success);
      };
    }, null, true, method === 'check');
    R.useEffect(() => {
      void load('openHistory', true);
      return () => { const controller = active.current; active.current = null; controller?.abort(); };
    }, []);
    R.useEffect(() => {
      const repo = text(status?.settings?.repo);
      if (busy || active.current || !repo || status?.configured !== true || status.outline !== 'unknown' || probedOutline.current === repo) return;
      probedOutline.current = repo;
      // A failed read-only probe is not evidence of absence; do not loop.
      void loadOutline(true);
    }, [busy, status]);
    const canRefreshHistory = view === 'history' && status?.configured === true;
    R.useEffect(() => {
      if (!canRefreshHistory) return;
      let lastProbe = -Infinity;
      const timer = setInterval(async () => {
        if (document.visibilityState !== 'visible' || active.current || background.current) return;
        const controller = new AbortController();
        background.current = controller;
        try {
          // These are Host cache reads, not GitHub checks, and never write settings.
          const [records, fresh] = await Promise.all([rpc('history', {}, controller.signal), rpc('status', {}, controller.signal)]);
          if (!controller.signal.aborted && Array.isArray(records.records)) { setHistory(records); setStatus(fresh); }
          if (!controller.signal.aborted && Date.now()-lastProbe>=60_000) {
            lastProbe=Date.now();
            const probed=await rpc('probeHistory',{},controller.signal);
            if(!controller.signal.aborted)setStatus(probed);
          }
        } catch {
          // Leave visible data intact; explicit Refresh reports an error to the user.
        } finally {
          if (background.current === controller) background.current = null;
        }
      }, 20_000);
      return () => { clearInterval(timer); background.current?.abort(); background.current = null; };
    }, [canRefreshHistory,status?.settings?.repo]);

    function saveSettings(event, confirmed = false) {
      event?.preventDefault();
      if (active.current || (confirmSettings && !confirmed)) return;
      const key = keyInput.current?.value.trim();
      const args = { repo: text(settings.repo).trim().replace(/^https:\/\/github\.com\//i,'').replace(/\/$/,'').replace(/\.git$/i,'').toLowerCase(), author: text(settings.author).trim(),
        readMinutes: Number(settings.readMinutes), timeZone: settings.timeZone, ...(key && { key }) };
      if (!repository.test(args.repo) || /\/(?:\.|\.\.)$/.test(args.repo)) return announce('invalidRepo', true);
      if (!args.author || args.author.length > 80) return announce('invalidAuthor', true);
      if (!minutes(args.readMinutes) || (key && !sharedKey.test(key))) return announce('invalidSettings', true);
       const replaceKey = !!key && status?.keySaved === true;
      const changeRepo = args.repo !== text(status?.settings?.repo).toLowerCase();
      if (!confirmed && (replaceKey || changeRepo)) { setConfirmSettings(replaceKey && changeRepo ? 'both' : replaceKey ? 'replace' : 'repo'); return; }
      setConfirmSettings('');
      return run(async call => {
        const fresh = await call('saveSettings', args);
        return () => {
          setStatus(fresh); setSettings(copySettings(fresh));
          if (key) clearSecrets();
          if (key || changeRepo) {
             setHistory(null); setPage(1); setOutline(null); setDraft(null); probedOutline.current = '';
          }
        };
      }, 'saved');
    }
    function generateKey() {
      setConfirmSettings('');
      const epoch=displayEpoch.current;
      return run(async call => {
        const result = await call('newKey');
        if (!sharedKey.test(text(result.key))) throw new Error('handoff key shape');
        return () => {
          if (keyInput.current) keyInput.current.value = '';
           if (epoch===displayEpoch.current && document.visibilityState==='visible') setGenerated(result.key);
           setStatus(current => ({ ...current, keySaved: true, configured: !!current?.settings?.repo }));
          setHistory(null);
        };
      }, 'keySaved');
    }
    function revealKey() {
      setConfirmSettings('');
      const epoch=displayEpoch.current;
      revealing.current=true;
      return run(async call => {
        const result = await call('revealKey', {confirmed:true});
        if (!sharedKey.test(text(result.key))) throw new Error('handoff key shape');
        return () => { if(epoch===displayEpoch.current && document.visibilityState==='visible') setGenerated(result.key); };
      }).finally(() => {revealing.current=false;});
    }
    function checkAuth() {
      return run(async call => {
        const fresh = await call('checkAuth');
        return () => { setStatus(fresh); announce(fresh.githubReady ? 'githubReady' : 'githubFailed', !fresh.githubReady, fresh.githubReady ? '' : text(fresh.error)); };
      });
    }
    function checkedOutline(result) {
      if (result.found === false) return { found: false, revision: null };
      if (result.found !== true || typeof result.body !== 'string' || !text(result.revision)) throw new Error('handoff outline shape');
      return result;
    }
    function loadOutline(probe = false) {
      return run(async call => {
        try {
          const result = checkedOutline(await call('readOutline'));
          const fresh = await call('status');
          return () => {
            setStatus(fresh); setOutline(result);
            if (!probe) {
              setView(fresh.outline === 'present' ? 'outline' : 'history');
              setDraft(current => current && ({ ...current, needsReview: current.revision !== result.revision,
                compared: current.compared || current.needsReview || current.revision !== result.revision }));
            }
          };
        } catch (error) {
          if (probe) return;
          if (error?.message === 'desktopOnly') throw error;
          return () => announce('outlineUnavailable', true);
        }
      }, null, !probe);
    }
    function publishOutline() {
      if (!draft || draft.needsReview || !draft.body.trim() || draft.body.trim().length > outlineLimit) return;
      return run(async call => {
        try {
          const published = checkedOutline(await call('publishOutline', { body: draft.body, revision: draft.revision }));
          if (!published.found) throw new Error('handoff publish shape');
          return () => {
            setOutline(published); setDraft(null); setView('outline');
             setStatus(current => ({ ...current, outline: 'present' }));
            announce('outlinePublished');
          };
        } catch (error) {
          if (error?.message === 'desktopOnly') throw error;
          return () => {
            if (/总纲正文|总纲不能包含/.test(error?.publicMessage ?? '')) return announce('outlineInvalid', true);
            setDraft(current => current && ({ ...current, needsReview: true }));
            setOutline(null);
            announce(error?.publicMessage === '总纲已被更新，请加载最新版本再合并。' ? 'outlineConflict' : 'outlinePublishFailed', true);
          };
        }
      });
    }
    const button = (label, fn, props = {}, icon = null) => h('button', { type: 'button', onClick: fn, disabled: busy, ...props }, icon, t(label));
    const muted = key => h('p', { className: 'cup-muted' }, t(key));
    const field = (key, child) => h('label', { className: 'cup-field', key }, h('span', null, t(key)), child);
    const input = (key, value, set, props = {}) => field(key, h('input', { value, onChange: e => set(e.target.value), disabled: busy, ...props }));
    const detail = record => h(R.Fragment, null,
      h('dl', null, ['date', 'author', 'device', ...(isNote(record) ? [] : ['project', ...legacyFields])].map(key => h('div', { key }, h('dt', null, t(key)),
         h('dd', null, (key === 'date' ? displayDate(record[key],status?.settings?.timeZone) : text(record[key])) || t('missing'))))),
      isNote(record) && h('p', { className: 'cup-body' }, record.body));

    function outlineText(record) {
      if (!record.found) return muted('outlineDeleted');
      const byline = [text(record.author), displayDate(record.date, status?.settings?.timeZone)].filter(Boolean).join(' · ');
      return h(R.Fragment, null, byline && h('p', { className: 'cup-muted' }, byline), h('p', { className: 'cup-body' }, record.body));
    }
    function outlineEditor() {
      return h('div', { className: 'cup-stack' },
        muted('outlineHelp'),
        field('outlineBody', h('textarea', { value: draft.body, maxLength: outlineLimit, disabled: busy, spellCheck: false,
          onChange: e => { const body = e.target.value; setDraft(current => ({ ...current, body })); } })),
        draft.compared && outline && h('div', { className: 'cup-card cup-stack' },
          h('h2', null, t('outlineLatest')), outlineText(outline),
          draft.needsReview && h('div', { className: 'cup-row' }, button(outline.found ? 'outlineRebase' : 'outlineRecreate', () => {
            setDraft(current => ({ ...current, revision: outline.revision, needsReview: false })); announce('outlineBaseChanged');
          }))),
        h('div', { className: 'cup-row' },
          button('publishOutline', publishOutline, { className: 'cup-accent', disabled: busy || draft.needsReview || !draft.body.trim() }),
          draft.needsReview && button('reloadOutline', () => loadOutline()),
          button('cancel', () => { setDraft(null); setNotice(null); })));
    }
    function outlineView() {
      return h('section', { className: 'cup-card cup-stack', 'aria-label': t('outline') }, h('h2', null, t('outline')),
        draft ? outlineEditor() : h(R.Fragment, null,
          outline?.found ? outlineText(outline) : !busy && muted('outlineUnavailable'),
          h('div', { className: 'cup-row' },
            outline?.found && button('editOutline', () => setDraft({ body: outline.body, revision: outline.revision, needsReview: false })),
            button('reloadOutline', () => loadOutline()))));
    }

    const pageCount = Math.max(1,Math.ceil(list(history?.records).filter(record=>record && typeof record==='object').length/pageSize));
    const page = Math.min(requestedPage,pageCount);
    R.useEffect(()=>{if(requestedPage>pageCount)setPage(pageCount);},[requestedPage,pageCount]);

    function historyView() {
      const records = list(history?.records).filter(record => record && typeof record === 'object').sort(newestFirst);
      const visible = records.slice((page-1)*pageSize,page*pageSize);
      const numbers = [...new Set([1,page-1,page,page+1,pageCount])].filter(n=>n>=1&&n<=pageCount).sort((a,b)=>a-b);
      const unreadable = history?.unreadable ?? status?.unreadable;
      return h('section', { className: 'cup-stack', 'aria-label': t('history') },
         h('div', { className: 'cup-card cup-stack' }, h('div', { className: 'cup-toolbar' },
           h('div', { className: 'cup-sync-heading' }, h('h2', null, t('records')), muted('syncHelp')),
           h('div', { className: 'cup-row' },
             button(syncing ? 'syncing' : 'sync', () => load('check', false, 'checked'), {
               className: `cup-accent cup-sync${syncing ? ' cup-syncing' : ''}`, disabled: busy || status?.configured !== true,
             }, syncing
               ? h('svg',{className:'cup-spinner',width:15,height:15,viewBox:'0 0 24 24',fill:'none',stroke:'currentColor',strokeWidth:2,strokeLinecap:'round','aria-hidden':true},
                   h('circle',{cx:12,cy:12,r:9,opacity:.22}),h('path',{d:'M12 3a9 9 0 0 1 9 9'}))
               : h('svg',{width:15,height:15,viewBox:'0 0 24 24',fill:'none',stroke:'currentColor',strokeWidth:1.8,strokeLinecap:'round',strokeLinejoin:'round','aria-hidden':true},
                   h('path',{d:'M20 4v5h-5M4 20v-5h5M4.9 9a7.5 7.5 0 0 1 12.5-3L20 9M4 15l2.6 3a7.5 7.5 0 0 0 12.5-3'}))),
             status?.hasNew && h('span',{className:'cup-sync-badge',role:'status'},t('newHandoffs')),
             button('refresh', () => load('history', !status, 'refreshed')))),
        h('p', { className: 'cup-muted cup-sync-meta', role:'status' }, syncing ? t('syncStatus') : `${t('lastCheck')}: ${displayDate(status?.checked,status?.settings?.timeZone) || t('never')}`),
        Number.isInteger(unreadable) && unreadable > 0 && h('p', { className: 'cup-muted' }, `${t('unreadable')}: ${unreadable}`)),
         (draft || status?.outline === 'missing') && h('section', { className: 'cup-card cup-stack', 'aria-label': t('outline') },
           draft ? outlineEditor() : h(R.Fragment, null, muted('outlineInvite'), h('div', { className: 'cup-row' },
             button('createOutline', () => { setDraft({ body: '', revision: null, needsReview: false }); setNotice(null); })))),
         records.length ? visible.map((record, i) => h('details', { className: 'cup-card cup-record', key: text(record.id) || `missing-${page}-${i}` },
           h('summary', null, h('span', { className: 'cup-record-meta' }, h('strong', null, text(record.author) || t('missing')),
             h('time', { className: 'cup-muted', dateTime: date(record.date) }, displayDate(record.date,status?.settings?.timeZone) || t('missing')))),
           h('div', { className: 'cup-record-detail' }, detail(record)))) : history && status?.checked ? h('div', {className:'cup-card'},muted('noRecords')) : null,
         records.length>0 && h('div',{className:'cup-row cup-pagination'},
           h('label',null,t('pageSize'),h('select',{value:pageSize,onChange:e=>{setPageSize(Number(e.target.value));setPage(1);}},[3,5,10].map(n=>h('option',{key:n,value:n},String(n))))),
           pageCount>1 && h('nav',{className:'cup-row','aria-label':t('historyPages')},
             button('previousPage',()=>setPage(page-1),{disabled:page===1}),
             numbers.map((n,i)=>h(R.Fragment,{key:n},i>0&&n-numbers[i-1]>1&&h('span',{'aria-hidden':true},'…'),
               h('button',{type:'button','aria-current':n===page?'page':undefined,onClick:()=>setPage(n)},String(n)))),
             button('nextPage',()=>setPage(page+1),{disabled:page===pageCount}))));
    }
    function settingsView() {
      const update = key => value => setSettings(current => ({ ...current, [key]: value }));
      const replacing = confirmSettings === 'replace' || confirmSettings === 'both';
      const switching = confirmSettings === 'repo' || confirmSettings === 'both';
      return h('form', { className: 'cup-stack', noValidate: true, onSubmit: saveSettings },
        h('section', { className: 'cup-card cup-stack' }, h('h2', null, t('relaySettings')),
          input('repo', settings.repo, update('repo'), { placeholder: 'owner/repo', maxLength: 250, autoCapitalize: 'none', spellCheck: false, disabled: busy || !!confirmSettings }),
           muted('repoHelp'), status && h('div',{className:'cup-row'},
             button('checkAuth', checkAuth, {disabled:busy || !!confirmSettings || status.configured!==true}),
             h('p',{className:'cup-muted'},t(status.githubReady ? 'githubReady' : 'githubUnknown'))), muted('githubHelp'),
           input('author', settings.author, update('author'), { maxLength: 80, disabled: busy || !!confirmSettings }), muted('authorHelp'),
          field('timeZone',h('select',{value:settings.timeZone,onChange:e=>update('timeZone')(e.target.value),disabled:busy||!!confirmSettings},
            h('option',{value:'system'},`${t('systemZone')} (${new Intl.DateTimeFormat().resolvedOptions().timeZone})`),
            [...new Set([...zones,...(settings.timeZone==='system'?[]:[settings.timeZone])])].map(z=>h('option',{key:z,value:z},z==='Asia/Shanghai'?t('chinaZone'):z))))),
        h('section', { className: 'cup-card cup-stack' }, h('h2', null, t('authorization')), muted('authInfo'),
          field('key', h('input', { ref: keyInput, type: 'password', disabled: busy || !!confirmSettings, autoComplete: 'off', spellCheck: false })),
           muted('secretHelp'), !confirmSettings && !generated && status && h('div', { className: 'cup-row' }, status.keySaved
             ? button('reveal', () => setConfirmSettings('reveal')) : button('generate', () => setConfirmSettings('new'))),
           confirmSettings === 'reveal' && h('div', { className: 'cup-stack' }, h('p', { role: 'status' }, t('revealQuestion')),
             h('div', { className: 'cup-row' }, button('confirmReveal', revealKey, { className: 'cup-accent' }), button('cancel', () => setConfirmSettings('')))),
           generated && h('div', { className: 'cup-stack' }, field('generated', h('input', { readOnly: true, value: generated, autoComplete: 'off', spellCheck: false, 'data-lpignore': 'true' })),
             h('div', { className: 'cup-row' }, button('hideKey', hideSecret, {disabled:false})))),
        h('details', { className: 'cup-card cup-timers' }, h('summary', null, t('timer')),
          h('div', { className: 'cup-stack' }, muted('timerHelp'),
            input('readMinutes', settings.readMinutes, update('readMinutes'), { type: 'number', min: 0, max: 1440, step: 1, disabled: busy || !!confirmSettings }))),
         confirmSettings === 'reveal' ? null : confirmSettings ? h('section', { className: 'cup-card cup-stack' },
          switching && h('p', null, t('changeRepoQuestion')), replacing && h('p', null, t('replaceKeyQuestion')),
           confirmSettings === 'new' && h('p', null, t('newKeyQuestion')),
          h('div', { className: 'cup-row' },
             confirmSettings === 'new' ? button('confirmKey', generateKey, { className: 'cup-accent' })
              : button(switching ? 'confirmRepo' : 'replaceKey', () => saveSettings(null, true), { className: 'cup-accent' }),
            button('cancel', () => setConfirmSettings(''))))
          : h('div', { className: 'cup-row' }, button('save', undefined, { type: 'submit', className: 'cup-accent', disabled: busy || !status })));
    }
    return h('div', { className: 'cup-handoff' }, h('style', null, css), h('div', { className: 'cup-inner' },
       h('header', { className: 'cup-head' }, h('span', {className:'cup-head-icon'}, h(Cup,{size:22})),
         h('div', {className:'cup-title'}, h('div', {className:'cup-row'},h('h1', null, t('title')),
           status && h('span', { className: 'cup-muted cup-state' }, t(status.configured ? 'configured' : 'notConfigured'))), muted('intro'))),
       h('nav', { className: 'cup-row cup-nav', 'aria-label': t('title') }, ['history', ...(status?.outline === 'present' ? ['outline'] : []), 'settings'].map(key => button(key, () => {
         if (key === view) return;
         if (revealing.current && active.current) {
           active.current.abort(); active.current=null; setBusy(false);
         }
        clearSecrets(); setConfirmSettings(''); setNotice(null); setView(key);
         if (key === 'history') void load('openHistory', !status);
        if (key === 'outline') void loadOutline();
       }, { key, disabled: busy && !revealing.current, 'aria-current': view === key ? 'page' : undefined }))),
       h('div', { className: 'cup-stack' }, busy && !syncing && h('div', { role: 'status', className: 'cup-stack' },
        h('p', { className: 'cup-muted' }, t(status ? 'busy' : 'initial')), h('progress', { 'aria-label': t('busy') })),
      notice && h('p', { role: notice.error ? 'alert' : 'status', className: notice.error ? 'cup-error' : 'cup-muted' },
        t(notice.key), notice.detail && h(R.Fragment, null, h('br'), notice.detail)),
       view === 'settings' ? settingsView() : view === 'outline' && status?.outline === 'present' ? outlineView() : historyView())));
  }
  return { inject: ['slots', 'locale'], apply(ctx) {
    ctx.effect(() => ctx.locale.register(ID, dictionaries), `${ID}: dictionaries`);
    const t = ctx.locale.bind(ID);
    ctx.slots.inject('main', () => ctx.slots.register({ name: 'main', key: ID, locale: ID }, Page));
    ctx.slots.inject('sidebar.panellist', () => ctx.slots.register({ name: 'sidebar.panellist', id: ID, order: 40, label: () => t('title') }, Cup));
  } };
} });
