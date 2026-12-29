import type { ChainedCommands } from '@tiptap/core';
import { EditorContent, useEditor, useEditorState, type Editor } from '@tiptap/react';
import { useRef, useState, type ReactNode } from 'react';
import { api } from './api.ts';
import { shrinkImage } from './shrinkImage.ts';
import { extensions, IMAGE_PATH } from './richText.ts';

type Props = { value: string; onChange: (markdown: string) => void };

/** `value` is read once. After that the editor owns the text and reports every change. */
export default function RichText({ value, onChange }: Props) {
  const [uploading, setUploading] = useState(0);
  const [error, setError] = useState('');

  const addImages = async (editor: Editor, files: File[]) => {
    setError('');
    setUploading((n) => n + files.length);
    for (const file of files) {
      try {
        const { name } = await api.uploadImage(await shrinkImage(file));
        const alt = file.name.replace(/\.\w+$/, '').replace(/[[\]\\]/g, '');
        if (!editor.isDestroyed) editor.chain().focus().setImage({ src: IMAGE_PATH + name, alt }).run();
      } catch (err) {
        setError(`${file.name}: ${(err as Error).message}`);
      }
      setUploading((n) => n - 1);
    }
  };

  /** Takes over a paste or drop that holds pictures. Returns false to leave anything else to the editor. */
  const takeImages = (editor: Editor, data: DataTransfer | null) => {
    const files = [...(data?.files ?? [])].filter((file) => file.type.startsWith('image/'));
    // Office apps add a picture of copied text. The text is what was meant.
    if (files.length === 0 || data!.getData('text/plain').trim()) return false;
    void addImages(editor, files);
    return true;
  };

  const editor: Editor = useEditor({
    extensions,
    content: value,
    contentType: 'markdown',
    injectCSS: false, // the content security policy blocks injected styles; see app.css
    editorProps: {
      attributes: { class: 'prose', role: 'textbox', 'aria-multiline': 'true', 'aria-label': 'Note' },
      handlePaste: (_view, event) => takeImages(editor, event.clipboardData),
      handleDrop: (view, event, _slice, moved) => {
        if (moved) return false;
        const position = view.posAtCoords({ left: event.clientX, top: event.clientY });
        if (position && event.dataTransfer?.files.length) editor.commands.setTextSelection(position.pos);
        return takeImages(editor, event.dataTransfer);
      },
    },
    onUpdate: ({ editor }) => onChange(editor.getMarkdown()),
  });
  return (
    <div className="rich">
      <Toolbar editor={editor} onImages={(files) => addImages(editor, files)} />
      {uploading > 0 && (
        <p className="notice" role="status">
          Adding image…
        </p>
      )}
      {error && (
        <p className="notice error" role="alert">
          {error}
        </p>
      )}
      <EditorContent editor={editor} />
    </div>
  );
}

const BLOCKS = [
  ['0', 'Text'],
  ['1', 'Heading 1'],
  ['2', 'Heading 2'],
  ['3', 'Heading 3'],
] as const;

function Toolbar({ editor, onImages }: { editor: Editor; onImages: (files: File[]) => void }) {
  const picker = useRef<HTMLInputElement>(null);
  const on = useEditorState({
    editor,
    selector: ({ editor }) => ({
      heading: String(editor.isActive('heading') ? editor.getAttributes('heading').level : 0),
      bold: editor.isActive('bold'),
      italic: editor.isActive('italic'),
      strike: editor.isActive('strike'),
      code: editor.isActive('code'),
      link: editor.isActive('link'),
      bulletList: editor.isActive('bulletList'),
      orderedList: editor.isActive('orderedList'),
      taskList: editor.isActive('taskList'),
      blockquote: editor.isActive('blockquote'),
      codeBlock: editor.isActive('codeBlock'),
      table: editor.isActive('table'),
      canUndo: editor.can().undo(),
      canRedo: editor.can().redo(),
    }),
  });

  const button = (label: string, icon: ReactNode, run: (chain: ChainedCommands) => ChainedCommands, active?: boolean, disabled?: boolean) => (
    <button
      type="button"
      title={label}
      aria-label={label}
      aria-pressed={active}
      disabled={disabled}
      onMouseDown={(e) => e.preventDefault()} // keeps the selection, and the keyboard open on phones
      onClick={() => run(editor.chain().focus()).run()}
    >
      {icon}
    </button>
  );

  const editLink = (chain: ChainedCommands) => {
    const url = prompt('Link address (leave empty to remove the link)', editor.getAttributes('link').href ?? 'https://');
    if (url === null) return chain;
    const range = chain.extendMarkRange('link');
    if (!url.trim() || url === 'https://') return range.unsetLink();
    // With nothing selected there is no text to link, so insert the address itself.
    if (editor.state.selection.empty && !on.link) {
      return range.insertContent({ type: 'text', text: url, marks: [{ type: 'link', attrs: { href: url } }] });
    }
    return range.setLink({ href: url });
  };

  return (
    <div className="format" role="toolbar" aria-label="Formatting">
      <select
        aria-label="Text style"
        value={on.heading}
        onChange={(e) => {
          const level = Number(e.target.value) as 0 | 1 | 2 | 3;
          const chain = editor.chain().focus();
          (level ? chain.setHeading({ level }) : chain.setParagraph()).run();
        }}
      >
        {BLOCKS.map(([value, label]) => (
          <option key={value} value={value}>
            {label}
          </option>
        ))}
        {Number(on.heading) > 3 && <option value={on.heading}>Heading {on.heading}</option>}
      </select>
      {button('Bold', <b>B</b>, (c) => c.toggleBold(), on.bold)}
      {button('Italic', <i>I</i>, (c) => c.toggleItalic(), on.italic)}
      {button('Strikethrough', <s>S</s>, (c) => c.toggleStrike(), on.strike)}
      {button('Inline code', <code>{'<>'}</code>, (c) => c.toggleCode(), on.code)}
      {button('Link', 'Link', editLink, on.link)}
      <button type="button" title="Add image" aria-label="Add image" onClick={() => picker.current!.click()}>
        Image
      </button>
      <input
        ref={picker}
        type="file"
        accept="image/*"
        multiple
        hidden
        onChange={(e) => {
          onImages([...e.target.files!]);
          e.target.value = ''; // so the same file can be chosen again
        }}
      />
      {button('Bullet list', '• List', (c) => c.toggleBulletList(), on.bulletList)}
      {button('Numbered list', '1. List', (c) => c.toggleOrderedList(), on.orderedList)}
      {button('Checklist', '☑ List', (c) => c.toggleTaskList(), on.taskList)}
      {button('Quote', '❝', (c) => c.toggleBlockquote(), on.blockquote)}
      {button('Code block', '{ }', (c) => c.toggleCodeBlock(), on.codeBlock)}
      {button('Divider', '―', (c) => c.setHorizontalRule())}
      {!on.table && button('Insert table', 'Table', (c) => c.insertTable({ rows: 3, cols: 3, withHeaderRow: true }))}
      {button('Undo', '↶', (c) => c.undo(), undefined, !on.canUndo)}
      {button('Redo', '↷', (c) => c.redo(), undefined, !on.canRedo)}
      {on.table && (
        <div className="table-tools" role="group" aria-label="Table">
          {button('Add row below', '+ Row', (c) => c.addRowAfter())}
          {button('Add column to the right', '+ Column', (c) => c.addColumnAfter())}
          {button('Delete row', '− Row', (c) => c.deleteRow())}
          {button('Delete column', '− Column', (c) => c.deleteColumn())}
          {button('Delete table', 'Delete table', (c) => c.deleteTable())}
        </div>
      )}
    </div>
  );
}
