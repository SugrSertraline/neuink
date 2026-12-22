import { BookOpenText, ExternalLink } from 'lucide-react';
import { WorkspaceRecoverySettings } from './WorkspaceRecoverySettings';
import { CloudAccountSettings } from './CloudAccountSettings';
import { Button } from '@/components/ui/button';
import { SettingsGroup, SettingsPage } from './SettingsPrimitives';
import type { SettingsNavigationTarget } from '../settingsCatalog';
import { ParserSettingsSection } from './ParserSettingsSection';
import { ZoteroSettingsSection } from './ZoteroSettingsSection';
import { MineruSettingsSection } from './MineruSettingsSection';
import type { SettingsPanelLayoutProps } from './SettingsPanelLayout';

/** The shared settings viewport owns scrolling across these pages. */
export function DataSettingsSection({ props, navigationTarget }: {
  props: SettingsPanelLayoutProps;
  navigationTarget?: SettingsNavigationTarget | null;
}) {
  return <>
    <ParserSettingsSection props={props} />
    <SettingsPage tab="imports" title="导入与来源" description="连接本地资料目录，或导入已经解析好的论文。">
      <ZoteroSettingsSection workspaceRoot={props.workspaceRoot ?? props.workspaceSettings?.root ?? null} active={props.activeSettingsTab === 'imports'} />
      <MineruSettingsSection active={props.activeSettingsTab === 'imports'} />
        <section data-setting-id="parser-zip" tabIndex={-1} className="settings-group grid gap-3 border-t border-border">
          <h3 className="text-sm font-semibold">导入 MinerU 客户端结果</h3>
          <p className="text-xs leading-5 text-muted-foreground">
            在 MinerU 客户端解析 PDF 后，可直接导入完整结果目录，或导入 ZIP／RAR 压缩包。无需配置解析服务 URL 或 API Key。
          </p>
          <div className="text-xs leading-5 text-muted-foreground">
            <p>结果需包含 <code>content_list_v2.json</code> 或兼容的 <code>content_list.json</code>，以及正文引用的图片。</p>
            <ul className="mt-2 list-disc space-y-1 pl-4">
              <li>创建新条目：结果中还需包含原 PDF。</li>
              <li>导入已有 PDF 条目：无需重复附带 PDF。</li>
            </ul>
          </div>
          <div>
            <Button size="sm" type="button" variant="outline" onClick={() => {
              props.onOpenMineruClientGuide();
            }}>
              <BookOpenText aria-hidden="true" />查看客户端导入图文教程
            </Button>
          </div>
        </section>
    </SettingsPage>
    <SettingsPage tab="account" title="账户与同步" description="请在东北大学校园网环境下使用云端服务。本地阅读无需登录。">
      <CloudAccountSettings navigationTarget={navigationTarget} active={props.activeSettingsTab === 'account'} />

    </SettingsPage>
    <SettingsPage tab="storage" title="存储与恢复" description="查看本机资料位置，处理未保存的草稿。">
      <SettingsGroup id="data-workspace" title="本机资料与存储"
        description="便携版和 Windows 安装版均使用程序文件夹内的 data，无需选择或配置路径。">
        <p className="break-all text-xs leading-5 text-muted-foreground">
          {props.workspaceSettings?.data_root || props.workspaceCurrentLabel || '正在读取数据位置…'}
        </p>
        <p className="mt-2 text-xs leading-5 text-muted-foreground">论文、笔记、聊天、模型设置和阅读状态保存在这里。更换电脑时，退出 Neuink 后复制整个程序文件夹；升级时保留 data。</p>
        {props.workspaceSettings?.legacy_import_notice && <p role="status" className="mt-2 text-xs leading-5">{props.workspaceSettings.legacy_import_notice}</p>}
        <div className="mt-3 flex flex-wrap items-center gap-2">
        <Button disabled={props.workspaceBusy || !props.workspaceCurrentLabel}
          size="sm" type="button" variant="outline" onClick={props.onOpenCurrentWorkspace}>
          <ExternalLink />在资源管理器中显示资料库
        </Button>
        <WorkspaceRecoverySettings />
        </div>
      </SettingsGroup>
    </SettingsPage>
  </>;
}
