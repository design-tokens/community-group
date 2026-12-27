import { editor as monacoEditor } from 'monaco-editor';
import { useLayoutEffect, useRef, useState } from 'preact/hooks';
import editorWorker from 'monaco-editor/editor/editor.worker?worker';
import jsonWorker from 'monaco-editor/languages/features/json/json.worker?worker';
import { DEFAULT_MONACO_OPTIONS } from '../lib/monaco';
import s from './editor.module.css';

self.MonacoEnvironment = {
  getWorker(_: any, label: string) {
    if (label === 'json') {
      return new jsonWorker();
    }

    // To add other langs, see:
    // https://github.com/microsoft/monaco-editor/blob/main/samples/browser-esm-vite-react/src/userWorker.ts

    return new editorWorker();
  },
};

export interface EditorProps {
  path: string;
  options?: monacoEditor.IStandaloneEditorConstructionOptions;
  defaultValue?: string;
  onChange?: (
    changes: monacoEditor.IModelContentChangedEvent,
    contents: string,
  ) => void;
}

export default function Editor({
  path,
  defaultValue,
  onChange,
  options,
}: EditorProps) {
  const [editor, setEditor] =
    useState<monacoEditor.IStandaloneCodeEditor | null>(null);
  const monacoEl = useRef(null);

  // mount: setup
  const onChangeRef = useRef(onChange);
  onChangeRef.current = onChange;
  useLayoutEffect(() => {
    setEditor((prev) => {
      if (prev) return prev;
      const editor = monacoEditor.create(monacoEl.current!, {
        ...DEFAULT_MONACO_OPTIONS,
        ...options,
        model: monacoEditor.createModel(defaultValue || '', 'json'),
      });
      editor.getModel()?.onDidChangeContent((changes) => {
        onChangeRef.current?.(changes, editor.getModel()?.getValue() || '');
      });
      return editor;
    });
    return () => editor?.dispose();
  }, []);

  // Listen for path and defaultValue changes. A layout effect, so that it runs
  // before the next key press.
  const pathRef = useRef(path);
  useLayoutEffect(() => {
    if (defaultValue === undefined || !editor) return; // it can be empty

    // Edits come back as the new defaultValue. Don’t replace the model then: that
    // would move the cursor to the start and clear the undo history.
    const isSameFile = pathRef.current === path;
    pathRef.current = path;
    if (isSameFile && editor.getValue() === defaultValue) return;

    editor.setModel(monacoEditor.createModel(defaultValue, 'json'));
    editor.getModel()?.onDidChangeContent((changes) => {
      onChangeRef.current?.(changes, editor.getModel()?.getValue() || '');
    });
  }, [editor, path, defaultValue]);

  return <div class={s.editor} ref={monacoEl} />;
}
