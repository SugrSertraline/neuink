import { Markdown } from '@tiptap/markdown';
import TaskList from '@tiptap/extension-task-list';
import { Marked, type marked } from 'marked';

// Tiptap registers every extension tokenizer via marked.use(). Its default parser
// is process-wide, so reusing it retains every previous editor's tokenizers.
export const NoteMarkdown = Markdown.extend({
  addOptions() {
    return {
      ...this.parent?.(),
      // Tiptap types the parser as the callable singleton but uses its instance API.
      marked: new Marked() as unknown as typeof marked,
    };
  },
});

// Tiptap's task parser splits the entire remaining document into lines on
// every block. Only task markers can begin a task list, including nested lists.
const taskTokenizer = TaskList.config.markdownTokenizer;
export const NoteTaskList = taskTokenizer ? TaskList.extend({
  markdownTokenizer: {
    ...taskTokenizer,
    tokenize(src, tokens, lexer) {
      if (!/^\s*[-+*]\s+\[[ xX]\]\s/.test(src)) return;
      return taskTokenizer.tokenize(src, tokens, lexer);
    },
  },
}) : TaskList;
