// @vitest-environment jsdom
import { useState } from 'react';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { Tabs } from '@/components/ui/tabs';
import { cloudAccount } from '@/shared/ipc/cloudAccountApi';
import { officialMineruConfigured, verifyOfficialMineru, forgetOfficialMineru } from '@/shared/ipc/mineruApi';
import { OFFICIAL_MINERU_ENDPOINT, OXR_PARSER_ENDPOINT, SOMARK_PARSER_ENDPOINT, parserCredential, parserDisplayName } from '@/shared/lib/parserSettings';
import { ParserSettingsSection } from './ParserSettingsSection';
vi.mock('@/shared/ipc/cloudAccountApi', () => ({ cloudAccount: vi.fn() }));
vi.mock('@/shared/ipc/mineruApi', () => ({
  officialMineruConfigured: vi.fn(async () => false), verifyOfficialMineru: vi.fn(), forgetOfficialMineru: vi.fn()
}));
function Harness() {
  const [endpoint, setEndpoint] = useState('neuink-account');
  return <Tabs value="parser"><ParserSettingsSection props={{ parserEndpoint:endpoint,
    activeSettingsTab:'parser', settings:{ profiles:[], assistant_profile_id:null, translation_profile_id:null },
    translationAutomation:{ auto_translate_pdf:false, segment_types:[] },
    onParserEndpointChange:setEndpoint, onSetActiveSettingsTab:vi.fn() }} /></Tabs>;
}
beforeEach(() => {
  window.localStorage.clear(); vi.clearAllMocks();
  HTMLElement.prototype.scrollIntoView = vi.fn();
  vi.stubGlobal('ResizeObserver', class { observe() {} unobserve() {} disconnect() {} });
});
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });
const selector = () => screen.getByRole('combobox', { name: '默认解析服务' });
async function choose(name: string) {
  fireEvent.keyDown(selector(), { key: 'ArrowDown' });
  fireEvent.click(await screen.findByRole('option', { name }));
}
it('only enables official MinerU after verification and keeps its credential out of the existing services', async () => {
  let finish!: (stats: { pages: number; segments: number }) => void;
  vi.mocked(verifyOfficialMineru).mockReturnValueOnce(new Promise(resolve => { finish = resolve; }));
  render(<Harness />);
  const service = screen.getByRole('region', { name: 'MinerU 官方服务' });
  fireEvent.click(service.querySelector('summary')!);
  const input = screen.getByLabelText('MinerU API Token') as HTMLInputElement;
  const verify = within(service).getByRole('button', { name: '测试并保存' }) as HTMLButtonElement;
  expect(verify.disabled).toBe(true);
  fireEvent.change(input, { target: { value: ' fixture-only ' } });
  expect(input.type).toBe('password');
  fireEvent.click(verify);
  fireEvent.click(verify);
  expect(verifyOfficialMineru).toHaveBeenCalledTimes(1);
  expect(verifyOfficialMineru).toHaveBeenCalledWith('fixture-only');
  expect(verify.disabled).toBe(true);
  finish({ pages: 2, segments: 14 });
  await screen.findByText(/已回读 2 页、14 个片段/);
  expect(input.value).toBe('');
  expect(JSON.stringify(window.localStorage)).not.toContain('fixture-only');
  expect(selector().textContent).toContain('NeuInk 账号解析');
  await choose('MinerU 官方服务');
  expect(selector().textContent).toContain('MinerU 官方服务');
  expect(parserCredential(OFFICIAL_MINERU_ENDPOINT, 'somark')).toBe('');
  expect(parserDisplayName(OFFICIAL_MINERU_ENDPOINT)).toBe('MinerU 官方服务');
  expect(screen.queryByLabelText('服务 API Key')).toBeNull();
});
it('preserves the last verified credential on failure and allows clearing it when inactive', async () => {
  vi.mocked(officialMineruConfigured).mockResolvedValueOnce(true);
  vi.mocked(verifyOfficialMineru).mockRejectedValueOnce('MinerU Token 无效或已过期');
  render(<Harness />);
  const service = screen.getByRole('region', { name: 'MinerU 官方服务' });
  fireEvent.click(service.querySelector('summary')!);
  await within(service).findByText('清除 Token');
  const input = screen.getByLabelText('MinerU API Token');
  fireEvent.change(input, {target: {value: 'invalid'}});
  fireEvent.click(within(service).getByText('测试并保存'));
  expect((await screen.findByRole('alert')).textContent).toContain('无效');
  expect(selector().textContent).toContain('NeuInk 账号解析');
  fireEvent.click(within(service).getByText('取消'));
  fireEvent.click(within(service).getByText('清除 Token'));
  await waitFor(() => expect(within(service).queryByText('清除 Token')).toBeNull());
  expect(forgetOfficialMineru).toHaveBeenCalledOnce();
});
it('keeps official parsing selected when account access is unavailable', async () => {
  vi.mocked(officialMineruConfigured).mockResolvedValueOnce(true);
  vi.mocked(cloudAccount).mockResolvedValueOnce({available:false}).mockResolvedValueOnce({available:true});
  render(<Harness />);
  await screen.findByText('已验证');
  await choose('MinerU 官方服务');
  await choose('NeuInk 账号解析');
  await screen.findByRole('alert');
  expect(selector().textContent).toContain('MinerU 官方服务');
  await choose('NeuInk 账号解析');
  await waitFor(() => expect(selector().textContent).toContain('账号解析'));
});
it('only enables saved connections and never switches on edit or save', async () => {
  render(<Harness />);
  const oxr = screen.getByLabelText('SoMark API Key') as HTMLInputElement;
  const panel = oxr.closest('details')!;
  expect(panel.open).toBe(false);
  fireEvent.click(panel.querySelector('summary')!);
  expect(panel.open).toBe(true);
  fireEvent.change(oxr, {target: {value: 'test'}});
  expect(selector().textContent).toContain('NeuInk 账号解析');
  expect(localStorage.getItem('neuink.parser.oxrApiKey')).toBeNull();
  const service = within(oxr.closest('section')!);
  fireEvent.click(service.getByRole('button', { name: '查看SoMark密钥' }));
  expect(oxr.type).toBe('text');
  expect(localStorage.getItem('neuink.parser.oxrApiKey')).toBeNull();
  fireEvent.click(service.getByRole('button', { name: '隐藏SoMark密钥' }));
  expect(oxr.type).toBe('password');
  fireEvent.click(service.getByRole('button', { name: '保存配置' }));
  expect(localStorage.getItem('neuink.parser.oxrApiKey')).toBe('test');
  expect(selector().textContent).toContain('NeuInk 账号解析');
  await choose('SoMark 官方服务');
  expect(selector().textContent).toContain('SoMark');
  expect(screen.queryByLabelText('服务 API Key')).toBeNull();
});
it('removes the retired URL and key controls and retains the automatic import preference', () => {
  render(<Harness />);
  expect(screen.queryByLabelText('MinerU URL')).toBeNull();
  expect(screen.queryByLabelText('服务 API Key')).toBeNull();
  expect(screen.queryByText('自建 MinerU')).toBeNull();
  fireEvent.click(screen.getByRole('switch'));
  expect(localStorage.getItem('neuink.parser.autoParseOnPdfImport')).toBe('1');
});

it('offers anonymous OXR independently and isolates each service credential', async () => {
  render(<Harness />);
  fireEvent.click(screen.getByRole('switch'));
  await choose('OXR 公共服务');
  expect(screen.getByText(/新导入的 PDF 也会自动上传/)).toBeTruthy();
  fireEvent.click(screen.getByRole('button', { name: '取消' }));
  await waitFor(() => expect(document.activeElement).toBe(selector()));
  expect(selector().textContent).toContain('NeuInk 账号解析');
  await choose('OXR 公共服务');
  fireEvent.click(screen.getByRole('button', { name: '设为默认解析服务' }));
  expect(selector().textContent).toContain('OXR 公共服务');
  expect(localStorage.getItem('neuink.parser.oxrApiKey')).toBeNull();
  expect(parserCredential(OXR_PARSER_ENDPOINT, 'private')).toBe('dummy');
  expect(parserCredential(SOMARK_PARSER_ENDPOINT, 'private')).toBe('private');
  expect(parserCredential('https://other.invalid/parse/async', 'private')).toBe('');
  expect(parserCredential('http://localhost:18000', 'private')).toBe('');
});
