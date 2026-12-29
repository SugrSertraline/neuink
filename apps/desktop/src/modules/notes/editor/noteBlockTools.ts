import type { ChainedCommands, Editor } from '@tiptap/core';
import { Braces, CheckSquare, Heading2, Heading3, List, ListOrdered, MessageSquareQuote, type LucideIcon } from 'lucide-react';

export type NoteBlockTool = {
  icon: LucideIcon;
  label: string;
  keywords: string;
  active: (editor: Editor) => boolean;
  apply: (chain: ChainedCommands) => ChainedCommands;
};

// Inline tools and the slash picker share the command, but prepare the selection differently.
export const noteBlockGroups: Record<'headings' | 'lists' | 'blocks', NoteBlockTool[]> = {
  headings: [
    {
      icon: Heading2, label: '二级标题', keywords: 'heading h2 title 标题',
      active: editor => editor.isActive('heading', { level: 2 }),
      apply: chain => chain.toggleHeading({ level: 2 })
    },
    {
      icon: Heading3, label: '三级标题', keywords: 'heading h3 title 标题',
      active: editor => editor.isActive('heading', { level: 3 }),
      apply: chain => chain.toggleHeading({ level: 3 })
    }
  ],
  lists: [
    {
      icon: List, label: '无序列表', keywords: 'bullet list ul 列表',
      active: editor => editor.isActive('bulletList'),
      apply: chain => chain.toggleBulletList()
    },
    {
      icon: ListOrdered, label: '有序列表', keywords: 'ordered list ol 编号',
      active: editor => editor.isActive('orderedList'),
      apply: chain => chain.toggleOrderedList()
    },
    {
      icon: CheckSquare, label: '任务列表', keywords: 'task todo checkbox 任务 待办',
      active: editor => editor.isActive('taskList'),
      apply: chain => chain.toggleTaskList()
    }
  ],
  blocks: [
    {
      icon: MessageSquareQuote, label: '引用', keywords: 'quote blockquote',
      active: editor => editor.isActive('blockquote'),
      apply: chain => chain.toggleBlockquote()
    },
    {
      icon: Braces, label: '代码块', keywords: 'code block 代码',
      active: editor => editor.isActive('codeBlock'),
      apply: chain => chain.toggleCodeBlock()
    }
  ]
};
