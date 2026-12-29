// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { CloudProfileSettings } from './CloudProfileSettings';
const call=vi.hoisted(()=>vi.fn());
vi.mock('@/shared/ipc/cloudAccountApi',()=>({cloudAccount:call}));
afterEach(()=>{cleanup();call.mockReset();});
const profile={username:'alice',nickname:'',full_name:'',email:'',bio:'',affiliation:'',profile_revision:3,admin:false};
const storage={quota:2147483648,used_bytes:2147483648,reserved_bytes:0,available_bytes:0,file_bytes:2147483648,metadata_bytes:0};
it('keeps profile optional and warns when quota is exhausted',async()=>{
  call.mockResolvedValueOnce(profile).mockResolvedValueOnce(storage);
  render(<CloudProfileSettings account={{endpoint:'https://example.test',server_id:'s',account_id:'a',username:'alice'}}/>);
  await screen.findByRole('button',{name:'编辑资料'});
  expect(screen.queryByText('未填写')).toBeNull();
  expect(screen.getByRole('heading', { name: 'alice' })).toBeTruthy();
  expect(screen.getByText('已登录')).toBeTruthy();
  expect(screen.queryByLabelText('昵称')).toBeNull();
  fireEvent.click(screen.getByRole('button',{name:'编辑资料'}));
  expect(await screen.findByLabelText('昵称')).toHaveProperty('value','');
  expect(screen.getByText(/可用空间已用完/)).toBeTruthy();
  expect(screen.getByText(/邮箱尚未验证/)).toBeTruthy();
});
it('sends the revision and retains unsaved edits on conflict',async()=>{
  call.mockResolvedValueOnce(profile).mockResolvedValueOnce(storage);
  render(<CloudProfileSettings account={{endpoint:'https://example.test',server_id:'s',account_id:'a',username:'alice'}}/>);
  fireEvent.click(await screen.findByRole('button',{name:'编辑资料'}));
  fireEvent.change(await screen.findByLabelText('昵称'),{target:{value:'新昵称'}});
  call.mockRejectedValueOnce('资料已在其他设备修改');
  fireEvent.click(screen.getByRole('button',{name:'保存'}));
  await waitFor(()=>expect(screen.getByRole('alert').textContent).toContain('其他设备'));
  expect(screen.getByLabelText('昵称')).toHaveProperty('value','新昵称');
  expect(call).toHaveBeenLastCalledWith({action:'save_profile',profile:{...profile,nickname:'新昵称'}});
});

it('keeps dirty dialog open on Escape and explicitly discards edits',async()=>{
 call.mockResolvedValueOnce(profile).mockResolvedValueOnce(storage);
 render(<CloudProfileSettings account={{endpoint:'https://example.test',server_id:'s',account_id:'a',username:'alice'}}/>);
 fireEvent.click(await screen.findByRole('button',{name:'编辑资料'}));fireEvent.change(screen.getByLabelText('昵称'),{target:{value:'Unsaved'}});
 fireEvent.keyDown(screen.getByRole('dialog'),{key:'Escape'});
 expect(screen.getByLabelText('昵称')).toHaveProperty('value','Unsaved');
 fireEvent.click(screen.getByRole('button',{name:'放弃修改'}));await waitFor(()=>expect(screen.queryByRole('dialog')).toBeNull());
 expect(screen.queryByText('未填写')).toBeNull();
});

it('keeps profile editing available when quota lookup fails and retries only storage', async () => {
  call.mockResolvedValueOnce(profile).mockRejectedValueOnce('offline').mockResolvedValueOnce(storage);
  render(<CloudProfileSettings account={{ endpoint: 'https://example.test', server_id: 's', account_id: 'a', username: 'alice' }} />);
  expect(await screen.findByRole('button', { name: '编辑资料' })).toBeTruthy();
  fireEvent.click(await screen.findByRole('button', { name: '重试' }));
  expect(await screen.findByLabelText('云端空间使用量')).toBeTruthy();
  expect(call.mock.calls.filter(([r]) => r.action === 'profile')).toHaveLength(1);
});
