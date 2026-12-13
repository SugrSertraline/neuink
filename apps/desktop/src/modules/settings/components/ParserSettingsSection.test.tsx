// @vitest-environment jsdom
import { useState } from 'react';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { Tabs } from '@/components/ui/tabs';
import { cloudAccount } from '@/shared/ipc/cloudAccountApi';
import { OXR_PARSER_ENDPOINT, SOMARK_PARSER_ENDPOINT, parserCredential } from '@/shared/lib/parserSettings';
import { ParserSettingsSection } from './ParserSettingsSection';
vi.mock('@/shared/ipc/cloudAccountApi', () => ({ cloudAccount: vi.fn() }));
function Harness() {
  const [endpoint, setEndpoint] = useState('http://localhost:18000');
  const [key, setKey] = useState('');
  return <Tabs value="parser"><ParserSettingsSection props={{ customParserEndpoint:endpoint, customParserApiKey:key,
    activeSettingsTab:'parser', settings:{ profiles:[], assistant_profile_id:null, translation_profile_id:null },
    translationAutomation:{ auto_translate_pdf:false, segment_types:[] },
    onParserEndpointChange:setEndpoint, onParserApiKeyChange:setKey, onSetActiveSettingsTab:vi.fn() }} /></Tabs>;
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
it('checks account access before switching and preserves the self-hosted connection', async () => {
  vi.mocked(cloudAccount).mockResolvedValueOnce({available:false}).mockResolvedValueOnce({available:true});
  render(<Harness />);
  await choose('NeuInk 账号解析');
  await screen.findByRole('alert');
  expect(selector().textContent).toContain('自建 MinerU');
  await choose('NeuInk 账号解析');
  await waitFor(() => expect(selector().textContent).toContain('账号解析'));
  await choose('自建 MinerU');
  expect((screen.getByLabelText('MinerU URL') as HTMLInputElement).value).toBe('http://localhost:18000');
});
it('only enables saved connections and never switches on expand or save', async () => {
  render(<Harness />);
  const oxr = screen.getByLabelText('SoMark API Key') as HTMLInputElement;
  fireEvent.click(oxr.closest('details')!.querySelector('summary')!);
  fireEvent.change(oxr, {target: {value: 'test'}});
  expect(selector().textContent).toContain('自建 MinerU');
  expect(localStorage.getItem('neuink.parser.oxrApiKey')).toBeNull();
  fireEvent.click(oxr.closest('details')!.querySelectorAll('button')[1]);
  expect(localStorage.getItem('neuink.parser.oxrApiKey')).toBe('test');
  expect(selector().textContent).toContain('自建 MinerU');
  await choose('SoMark 官方服务');
  expect(selector().textContent).toContain('SoMark');
  expect((screen.getByLabelText('服务 API Key') as HTMLInputElement).value).toBe('');
});
it('blocks invalid URL changes and cancels a draft without changing the default', async () => {
  render(<Harness />);
  const input = screen.getByLabelText('MinerU URL') as HTMLInputElement;
  fireEvent.change(input, {target:{value:'not a url'}});
  const buttons = input.closest('details')!.querySelectorAll('button');
  fireEvent.click(buttons[1]);
  expect(screen.getByRole('alert').textContent).toContain('有效');
  fireEvent.click(buttons[0]);
  expect(input.value).toBe('http://localhost:18000');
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
  expect(selector().textContent).toContain('自建 MinerU');
  await choose('OXR 公共服务');
  fireEvent.click(screen.getByRole('button', { name: '设为默认解析服务' }));
  expect(selector().textContent).toContain('OXR 公共服务');
  expect(localStorage.getItem('neuink.parser.oxrApiKey')).toBeNull();
  expect(parserCredential(OXR_PARSER_ENDPOINT, 'local', 'private')).toBe('dummy');
  expect(parserCredential(SOMARK_PARSER_ENDPOINT, 'local', 'private')).toBe('private');
  expect(parserCredential('https://other.invalid/parse/async', 'local', 'private')).toBe('');
  expect(parserCredential('http://localhost:18000', 'local', 'private')).toBe('local');
});
