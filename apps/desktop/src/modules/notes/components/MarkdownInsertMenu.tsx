import type { Editor } from '@tiptap/core';
import {
  AlertTriangle,
  CheckCircle2,
  GitBranch,
  ImagePlus,
  Info,
  Lightbulb,
  Pilcrow,
  SeparatorHorizontal,
  Sigma,
  Table2,
  XCircle
} from 'lucide-react';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';

import { Button } from '@/components/ui/button';
import {
  Command,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
  CommandSeparator
} from '@/components/ui/command';
import { Input } from '@/components/ui/input';
import { cn } from '@/lib/utils';

import type { CalloutVariant } from '../editor/CalloutBlock';
import { createDefaultDataTable } from '../editor/DataTableNode';
import { noteBlockGroups, type NoteBlockTool } from '../editor/noteBlockTools';

type MarkdownInsertMenuProps = {
  anchor: { left: number; top: number; mode?: 'toolbar' | 'slash'; quickActions?: string[] } | null;
  disabled: boolean;
  editor: Editor | null;
  imageBusy?: boolean;
  imageDisabled?: boolean;
  insertAt: number | null;
  onClose: (restoreFocus?: boolean) => void;
  onInsertImage: () => void;
  shouldDeleteTrigger?: boolean;
};

type InsertCommand = {
  disabled?: boolean;
  icon: ReactNode;
  keepOpen?: boolean;
  keywords: string;
  label: string;
  run: () => void;
};

const calloutOptions: Array<{
  icon: typeof Info;
  label: string;
  title: string;
  variant: CalloutVariant;
}> = [
  { variant: 'info', label: '信息提示', title: '关键背景', icon: Info },
  { variant: 'warning', label: '警告提示', title: '注意事项', icon: AlertTriangle },
  { variant: 'success', label: '结论提示', title: '已验证结论', icon: CheckCircle2 },
  { variant: 'error', label: '问题提示', title: '当前阻塞', icon: XCircle },
  { variant: 'tip', label: '建议提示', title: '实践建议', icon: Lightbulb }
];

// Match the position before typing "/" so paths, dates and code stay literal.
export function canTriggerSlashMenu(state: Editor['state']) {
  const { $from, empty } = state.selection;
  if (!empty || !$from.parent.isTextblock || $from.parent.type.spec.code) return false;
  if ((state.storedMarks ?? $from.marks()).some(mark => mark.type.spec.code || mark.type.name === 'link')) return false;
  const before = $from.nodeBefore;
  return !before || before.type.name === 'hardBreak' || /\s$/.test(before.text ?? '');
}

export function MarkdownInsertMenu({
  anchor,
  disabled,
  editor,
  imageBusy = false,
  imageDisabled = false,
  insertAt,
  onClose,
  onInsertImage,
  shouldDeleteTrigger = false
}: MarkdownInsertMenuProps) {
  const rootRef = useRef<HTMLDivElement | null>(null);
  const [customTableOpen, setCustomTableOpen] = useState(false);

  useEffect(() => {
    if (!anchor) {
      return undefined;
    }

    const closeFromPointer = (event: PointerEvent) => {
      if (rootRef.current && event.target instanceof Node && rootRef.current.contains(event.target)) {
        return;
      }
      if (event.target instanceof Element && event.target.closest('[data-note-insert-trigger][aria-expanded="true"]')) return;
      onClose(false);
    };

    window.addEventListener('pointerdown', closeFromPointer);
    return () => window.removeEventListener('pointerdown', closeFromPointer);
  }, [anchor, onClose]);

  useEffect(() => {
    if (!anchor) {
      setCustomTableOpen(false);
    }
  }, [anchor]);

  if (!anchor) {
    return null;
  }

  const runCommand = (command: InsertCommand) => {
    if (disabled || command.disabled) return;
    command.run();
    if (!command.keepOpen) {
      onClose();
    }
  };

  const quickActions = anchor.mode === 'toolbar' ? anchor.quickActions : undefined;
  // Block formatting uses the whole selection, just like the visible toolbar buttons.
  const blockSelection = () => commandAt(editor, anchor.mode === 'toolbar' ? null : insertAt, shouldDeleteTrigger);
  const blockCommands = (tools: NoteBlockTool[]): InsertCommand[] => tools
    .filter(tool => !quickActions?.includes(tool.label))
    .map(({ icon: Icon, label, keywords, apply }) => ({
      icon: <Icon size={14} aria-hidden="true" />,
      label,
      keywords,
      run: () => {
        const chain = blockSelection();
        if (chain) apply(chain).run();
      }
    }));
  const structureCommands: InsertCommand[] = [
    {
      icon: <Pilcrow size={14} aria-hidden="true" />,
      keywords: 'paragraph text body 正文',
      label: '正文',
      run: () => blockSelection()?.setParagraph().run()
    },
    ...blockCommands(noteBlockGroups.headings),
    ...blockCommands(noteBlockGroups.blocks),
    {
      icon: <SeparatorHorizontal size={14} aria-hidden="true" />,
      keywords: 'divider rule hr 分割线',
      label: '分割线',
      run: () => commandAt(editor, insertAt, shouldDeleteTrigger)?.setHorizontalRule().run()
    }
  ];

  const listCommands = blockCommands(noteBlockGroups.lists);

  const mediaCommands: InsertCommand[] = [
    {
      icon: <Sigma size={14} aria-hidden="true" />,
      keywords: 'inline math latex formula 行内公式 数学',
      label: '行内公式',
      run: () => insertInlineMath(editor, insertAt, shouldDeleteTrigger)
    },
    {
      icon: <Sigma size={14} aria-hidden="true" />,
      keywords: 'block display math latex formula $$ 行间公式 数学',
      label: '行间公式',
      run: () => insertBlockMath(editor, insertAt, shouldDeleteTrigger)
    },
    {
      icon: <GitBranch size={14} aria-hidden="true" />,
      keywords: 'mermaid diagram graph flowchart diagram 图表 流程图 架构图',
      label: 'Mermaid 图',
      run: () => insertMermaidDiagram(editor, insertAt, shouldDeleteTrigger)
    }
  ];
  const showImage = !quickActions?.includes('图片');
  if (showImage) {
    mediaCommands.push({
      disabled: imageBusy || imageDisabled,
      icon: <ImagePlus size={14} aria-hidden="true" />,
      keywords: 'image picture media 图片',
      label: imageBusy ? '图片导入中' : '图片',
      run: () => {
        if (shouldDeleteTrigger) {
          removeInsertTrigger(editor, insertAt);
        }
        onInsertImage();
      }
    });
  }
  const callouts: InsertCommand[] = calloutOptions.map((item) => ({
    icon: <item.icon size={14} aria-hidden="true" />,
    keywords: `callout note ${item.variant} 提示 ${item.label}`,
    label: item.label,
    run: () => insertCalloutBlock(editor, insertAt, shouldDeleteTrigger, item.variant)
  }));

  const dataCommands: InsertCommand[] = [
    {
      icon: <Table2 size={14} aria-hidden="true" />,
      keepOpen: true,
      keywords: 'custom table rows columns 自定义 表格 行 列',
      label: '普通表格',
      run: () => setCustomTableOpen(true)
    },
    {
      icon: <Table2 size={14} aria-hidden="true" />,
      keywords: 'data table 数据表 表格 筛选 排序',
      label: '数据表',
      run: () => insertDataTableWithTrailingParagraph(editor, insertAt, shouldDeleteTrigger)
    }
  ];

  const left = anchor.mode === 'toolbar' ? `calc(${anchor.left}px - 20rem)` : `${anchor.left}px`;
  return createPortal(
    <div ref={rootRef} role="dialog" aria-label="插入内容" data-note-insert-menu
      className="fixed z-[var(--z-menu)] w-80 max-w-[calc(100vw-1rem)] overflow-hidden rounded-lg border bg-popover text-popover-foreground shadow-lg"
      style={{
        left: `clamp(8px, ${left}, calc(100vw - 20rem - 8px))`,
        top: `clamp(8px, ${anchor.top}px, calc(100dvh - 32rem))`,
      }}
      onKeyDown={event => {
        if (event.key !== 'Escape' || event.nativeEvent.isComposing) return;
        event.preventDefault();
        event.stopPropagation();
        if (customTableOpen) setCustomTableOpen(false);
        else onClose();
      }}
    >
      {customTableOpen ? (
        <form className="grid max-h-[calc(100dvh-1rem)] gap-3 overflow-y-auto overscroll-contain p-3"
          onSubmit={event => {
            event.preventDefault();
            if (disabled) return;
            const fields = new FormData(event.currentTarget);
            insertTableWithTrailingParagraph(editor, insertAt, shouldDeleteTrigger,
              Number(fields.get('rows')), Number(fields.get('cols')));
            onClose();
          }}>
          <h3 className="text-sm font-medium">插入普通表格</h3>
          <div className="grid grid-cols-2 gap-2">
            <label className="grid gap-1 text-xs text-muted-foreground">行数
              <Input autoFocus className="h-7" name="rows" type="number" defaultValue="3" min={1} max={20} required
                onFocus={event => event.currentTarget.select()} />
            </label>
            <label className="grid gap-1 text-xs text-muted-foreground">列数
              <Input className="h-7" name="cols" type="number" defaultValue="3" min={1} max={12} required
                onFocus={event => event.currentTarget.select()} />
            </label>
          </div>
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs text-muted-foreground">首行为表头</span>
            <Button className="ml-auto" size="xs" type="button" variant="ghost" onClick={() => setCustomTableOpen(false)}>返回</Button>
            <Button size="xs" type="submit" disabled={disabled}>插入表格</Button>
          </div>
        </form>
      ) : (
        <Command label="插入内容" className="h-auto max-h-[min(31.5rem,calc(100dvh-1rem))] [&_[data-slot=command-input-wrapper]]:shrink-0">
          <CommandInput autoFocus placeholder="搜索插入项…" />
          <CommandList className="min-h-0 max-h-none overscroll-contain [scrollbar-width:thin]">
            <CommandEmpty className="py-4 text-xs text-muted-foreground">没有匹配的插入项</CommandEmpty>
            <InsertCommandGroup commands={[...mediaCommands, ...dataCommands]} disabled={disabled} heading={showImage ? '公式、图片与表格' : '公式、图表与表格'} onRun={runCommand} />
            <CommandSeparator className="mx-0" />
            <InsertCommandGroup commands={structureCommands} disabled={disabled} heading="段落" onRun={runCommand} />
            {listCommands.length > 0 && <>
              <CommandSeparator className="mx-0" />
              <InsertCommandGroup commands={listCommands} disabled={disabled} heading="列表" onRun={runCommand} />
            </>}
            <CommandSeparator className="mx-0" />
            <InsertCommandGroup commands={callouts} disabled={disabled} heading="提示块" onRun={runCommand} />
          </CommandList>
        </Command>
      )}
    </div>,
    document.body
  );
}

function InsertCommandGroup({
  commands,
  disabled,
  heading,
  onRun
}: {
  commands: InsertCommand[];
  disabled: boolean;
  heading: string;
  onRun: (command: InsertCommand) => void;
}) {
  return (
    <CommandGroup heading={heading} className="py-0.5 [&_[cmdk-group-items]]:grid [&_[cmdk-group-items]]:grid-cols-2 [&_[cmdk-group-items]]:gap-x-1">
      {commands.map((command) => (
        <CommandItem
          className={cn('h-7 min-w-0 gap-2 px-2 text-xs [&>svg:last-child]:hidden', command.disabled && 'opacity-45')}
          disabled={disabled || command.disabled}
          key={command.label}
          value={`${command.label} ${command.keywords}`}
          onSelect={() => onRun(command)}
        >
          {command.icon}
          <span className="min-w-0 flex-1 truncate">{command.label}</span>
        </CommandItem>
      ))}
    </CommandGroup>
  );
}

function commandAt(
  editor: Editor | null,
  insertAt: number | null,
  shouldDeleteTrigger: boolean
) {
  if (!editor) {
    return null;
  }
  const chain = editor.chain().focus();
  if (insertAt !== null) {
    if (shouldDeleteTrigger) {
      chain.deleteRange({ from: insertAt, to: insertAt + 1 });
    }
    chain.setTextSelection(insertAt);
  }
  return chain;
}

function removeInsertTrigger(editor: Editor | null, insertAt: number | null) {
  if (!editor || insertAt === null) {
    return;
  }
  editor.chain().focus().deleteRange({ from: insertAt, to: insertAt + 1 }).run();
}

function insertCalloutBlock(
  editor: Editor | null,
  insertAt: number | null,
  shouldDeleteTrigger: boolean,
  variant: CalloutVariant = 'info'
) {
  const config = calloutOptions.find((item) => item.variant === variant) ?? calloutOptions[0];

  commandAt(editor, insertAt, shouldDeleteTrigger)
    ?.insertContent([
      {
        type: 'calloutBlock',
        attrs: {
          title: config.title,
          variant: config.variant
        },
        content: [
          {
            type: 'paragraph',
            content: [
              {
                type: 'text',
                text: '写下关键背景、证据、风险或下一步行动。'
              }
            ]
          }
        ]
      },
      {
        type: 'paragraph'
      }
    ])
    .run();
}

function insertInlineMath(
  editor: Editor | null,
  insertAt: number | null,
  shouldDeleteTrigger: boolean
) {
  commandAt(editor, insertAt, shouldDeleteTrigger)
    ?.insertContent({ type: 'inlineMath', attrs: { latex: 'x' } })
    .run();
}

function insertBlockMath(
  editor: Editor | null,
  insertAt: number | null,
  shouldDeleteTrigger: boolean
) {
  commandAt(editor, insertAt, shouldDeleteTrigger)
    ?.insertContent([
      { type: 'blockMath', attrs: { latex: 'x' } },
      { type: 'paragraph' }
    ])
    .run();
}

function insertMermaidDiagram(
  editor: Editor | null,
  insertAt: number | null,
  shouldDeleteTrigger: boolean
) {
  commandAt(editor, insertAt, shouldDeleteTrigger)
    ?.insertContent([
      {
        type: 'mermaidDiagram',
        attrs: {
          code: 'graph TD\n  A[开始] --> B[结束]'
        }
      },
      { type: 'paragraph' }
    ])
    .run();
}

function insertTableWithTrailingParagraph(
  editor: Editor | null,
  insertAt: number | null,
  shouldDeleteTrigger: boolean,
  rows = 3,
  cols = 3
) {
  commandAt(editor, insertAt, shouldDeleteTrigger)
    ?.insertContent([
      createTableContent({ cols, rows, withHeaderRow: true }),
      {
        type: 'paragraph'
      }
    ])
    .run();
}

function insertDataTableWithTrailingParagraph(
  editor: Editor | null,
  insertAt: number | null,
  shouldDeleteTrigger: boolean
) {
  commandAt(editor, insertAt, shouldDeleteTrigger)
    ?.insertContent([
      {
        type: 'dataTable',
        attrs: {
          data: createDefaultDataTable()
        }
      },
      {
        type: 'paragraph'
      }
    ])
    .run();
}

function createTableContent({
  cols,
  rows,
  values,
  withHeaderRow
}: {
  cols: number;
  rows: number;
  values?: string[][];
  withHeaderRow: boolean;
}) {
  return {
    type: 'table',
    content: Array.from({ length: rows }, (_, rowIndex) => ({
      type: 'tableRow',
      content: Array.from({ length: cols }, (_, colIndex) => {
        const text = values?.[rowIndex]?.[colIndex] ?? '';
        const cellType = withHeaderRow && rowIndex === 0 ? 'tableHeader' : 'tableCell';

        return {
          type: cellType,
          content: [
            {
              type: 'paragraph',
              content: text
                ? [
                    {
                      type: 'text',
                      text
                    }
                  ]
                : []
            }
          ]
        };
      })
    }))
  };
}
