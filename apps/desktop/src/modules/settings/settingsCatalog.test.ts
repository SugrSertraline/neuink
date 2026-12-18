// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { SETTINGS_CATALOG, SETTINGS_CATEGORIES, readSettingsTab, searchSettings, settingsCategory, ADMIN_PASSWORD_RESET_COMMAND, ADMIN_PASSWORD_RESET_TARGET } from './settingsCatalog';

describe('settings discovery', () => {
  it('hides advanced assistant configuration from navigation and all settings searches', () => {
    expect(SETTINGS_CATEGORIES.find(item => item.id === 'models')?.tabs).toEqual(['models']);
    expect(SETTINGS_CATEGORIES.find(item => item.id === 'external-tools')?.tabs).toEqual(['external-tools']);
    for (const query of ['主助手', '子助手', 'MCP', 'Skills', '检索路径']) expect(searchSettings(query)).toEqual([]);
    expect(searchSettings('sciverse').map(item => item.id)).toEqual(['tools-services']);
    expect(searchSettings('JCR')[0]?.id).toBe('tools-venues');
    expect(searchSettings('文本检索器')[0]?.id).toBe('tools-model-access');
    expect(searchSettings('视觉编码服务')[0]?.id).toBe('tools-visual');
    expect(searchSettings('Reranker')[0]?.id).toBe('tools-rerank');
  });
  it.each([['data', 'account'], ['main-agent', 'models'], ['subagents', 'models'], ['getting-started', 'appearance'], ['removed-page', 'appearance']])('redirects the saved hidden page %s to %s', (saved, expected) => {
    window.localStorage.setItem('neuink.settings.lastTab', saved);
    expect(readSettingsTab()).toBe(expected);
    window.localStorage.clear();
  });
  it('finds user phrases and old names without indexing values', () => {
    expect(searchSettings('字体太小')[0].id).toBe('appearance-scale');
    expect(searchSettings('默认显示区域')[0].id).toBe('reader-regions');
    expect(searchSettings('自动生成阅读详略')[0].id).toBe('reader-auto-fold');
    expect(searchSettings('文本折叠')[0].id).toBe('reader-auto-fold');
    expect(searchSettings('默认打开PDF')[0].id).toBe('reader-open-pdf');
    expect(searchSettings('打开条目 PDF')[0].id).toBe('reader-open-pdf');
    expect(searchSettings(' API KEY ').map(item => item.id)).toContain('models-connections');
    expect(searchSettings('任务模型').map(item => item.id)).toContain('translation-model');
    expect(searchSettings('账号解析').map(item => item.id)).toContain('parser-account');
    expect(searchSettings('MinerU 官方').map(item => item.id)).toContain('parser-mineru-official');
    expect(searchSettings('MinerU').map(item => item.id)).not.toContain('parser-service');
    expect(searchSettings('不存在的密钥值')).toEqual([]);
    expect(searchSettings('')).toEqual([]);
  });
  it('gives each target a unique identity within the settings categories', () => {
    expect(SETTINGS_CATEGORIES.map(category => category.id)).toEqual([
      'appearance', 'reader', 'imports', 'parser', 'translation', 'models', 'agents', 'index', 'external-tools', 'account', 'storage',
    ]);
    expect(searchSettings('新手引导')).toEqual([]);
    expect(new Set(SETTINGS_CATALOG.map(item => item.id)).size).toBe(SETTINGS_CATALOG.length);
    for (const item of SETTINGS_CATALOG) expect(settingsCategory(item.tab)).toBeTruthy();
  });
});

it('requires the complete dedicated reset command and routes storage separately', () => {
  expect(searchSettings('重置密码')).toEqual([]);
  expect(searchSettings('/neuink::admin/account/password-reset')).toEqual([]);
  expect(searchSettings(ADMIN_PASSWORD_RESET_COMMAND)).toEqual([expect.objectContaining({ id: ADMIN_PASSWORD_RESET_TARGET, tab: 'account' })]);
  expect(SETTINGS_CATALOG.find(item => item.id === 'data-workspace')?.tab).toBe('storage');
});
