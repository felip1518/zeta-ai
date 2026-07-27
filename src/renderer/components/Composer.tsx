import { ChangeEvent, useCallback, useEffect, useRef, useState } from "react";
import { FileText, LoaderCircle, Paperclip, SendHorizonal, X } from "lucide-react";
import { Button } from "./Button";

const MAX_CHARS = 32_000;
const CHAR_WARN_THRESHOLD = 0.8;
const MAX_FILE_BYTES = 160_000;
const MAX_TOTAL_FILE_BYTES = 360_000;
const MAX_FILES = 8;

export type ImportedChatFile = {
  name: string;
  size: number;
  content: string;
};

function formatFileSize(size: number) {
  if (size < 1024) return `${size} B`;
  if (size < 1024 * 1024) return `${Math.round(size / 1024)} KB`;
  return `${(size / (1024 * 1024)).toFixed(1)} MB`;
}

export function Composer({
  disabled,
  onSubmit
}: {
  disabled?: boolean;
  onSubmit: (text: string, files?: ImportedChatFile[]) => void;
}) {
  const [text, setText] = useState("");
  const [files, setFiles] = useState<ImportedChatFile[]>([]);
  const [fileError, setFileError] = useState("");
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const wasDisabledRef = useRef(Boolean(disabled));

  const charCount = text.length;
  const nearLimit = charCount > MAX_CHARS * CHAR_WARN_THRESHOLD;
  const overLimit = charCount > MAX_CHARS;

  const resize = useCallback(() => {
    const el = textareaRef.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = `${Math.min(el.scrollHeight, 160)}px`;
  }, []);

  useEffect(() => {
    resize();
  }, [text, resize]);

  useEffect(() => {
    const becameEnabled = wasDisabledRef.current && !disabled;
    wasDisabledRef.current = Boolean(disabled);

    if (!becameEnabled) return;

    const frame = requestAnimationFrame(() => {
      textareaRef.current?.focus({ preventScroll: true });
    });

    return () => cancelAnimationFrame(frame);
  }, [disabled]);

  function submit() {
    const value = text.trim();
    if ((!value && files.length === 0) || disabled || overLimit) return;
    const filesToSend = files;
    setText("");
    setFiles([]);
    setFileError("");
    requestAnimationFrame(() => {
      if (textareaRef.current) textareaRef.current.style.height = "auto";
    });
    onSubmit(value || "Analise os arquivos importados.", filesToSend);
  }

  async function importFiles(event: ChangeEvent<HTMLInputElement>) {
    const selected = Array.from(event.target.files || []);
    event.target.value = "";
    if (selected.length === 0) return;

    setFileError("");
    const nextFiles: ImportedChatFile[] = [];
    let totalSize = files.reduce((acc, file) => acc + file.size, 0);

    for (const file of selected.slice(0, MAX_FILES)) {
      if (files.some((item) => item.name === file.name) || nextFiles.some((item) => item.name === file.name)) {
        continue;
      }
      if (file.size > MAX_FILE_BYTES) {
        setFileError(`Arquivo ignorado por tamanho: ${file.name}`);
        continue;
      }
      if (totalSize + file.size > MAX_TOTAL_FILE_BYTES) {
        setFileError("Limite total de arquivos importados atingido.");
        break;
      }
      const content = await file.text();
      nextFiles.push({ name: file.name, size: file.size, content });
      totalSize += file.size;
    }

    if (nextFiles.length > 0) {
      setFiles((current) => [...current, ...nextFiles].slice(0, MAX_FILES));
    }
  }

  function removeFile(name: string) {
    setFiles((current) => current.filter((file) => file.name !== name));
  }

  return (
    <div className="border-t border-white/[0.06] bg-[#080a0d]/92 px-6 py-4 backdrop-blur-xl">
      <div className="mx-auto max-w-4xl">
        <div className="flex flex-col gap-2 rounded-2xl border border-white/[0.07] bg-white/[0.02] p-3 transition focus-within:border-orange-400/25 focus-within:bg-white/[0.04]">
          {files.length > 0 && (
            <div className="flex flex-wrap gap-2 border-b border-white/[0.06] pb-2">
              {files.map((file) => (
                <div key={file.name} className="flex max-w-full items-center gap-2 rounded-xl border border-white/[0.06] bg-white/[0.03] px-3 py-1.5 text-xs text-zinc-300">
                  <FileText size={14} className="shrink-0 text-orange-300" />
                  <span className="truncate">{file.name}</span>
                  <span className="shrink-0 text-zinc-500">{formatFileSize(file.size)}</span>
                  <button type="button" onClick={() => removeFile(file.name)} className="shrink-0 rounded-md p-0.5 text-zinc-500 hover:bg-white/10 hover:text-zinc-100">
                    <X size={13} />
                  </button>
                </div>
              ))}
            </div>
          )}

          {fileError && <div className="px-1 text-xs text-red-200">{fileError}</div>}

          <div className="flex items-end gap-3">
            <input ref={fileInputRef} type="file" multiple className="hidden" onChange={importFiles} />
            <button
              type="button"
              title="Importar arquivos para o contexto"
              onClick={() => fileInputRef.current?.click()}
              disabled={disabled}
              className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-white/[0.06] bg-white/[0.02] text-zinc-500 transition hover:bg-white/[0.06] hover:text-zinc-300 disabled:pointer-events-none disabled:opacity-30"
            >
              <Paperclip size={16} />
            </button>

            <textarea
              ref={textareaRef}
              value={text}
              onChange={(e) => setText(e.target.value)}
              disabled={disabled}
              rows={1}
              placeholder="Descreva sua tarefa. @ para mencionar arquivos..."
              className="max-h-40 min-h-[40px] flex-1 resize-none bg-transparent px-2 py-2 text-sm text-zinc-200 outline-none placeholder:text-zinc-600"
              onKeyDown={(e) => {
                if (e.key === "Enter" && !e.shiftKey) {
                  e.preventDefault();
                  submit();
                }
              }}
            />

            <Button disabled={disabled || (!text.trim() && files.length === 0) || overLimit} type="button" onClick={submit}>
              {disabled ? (
                <>
                  <LoaderCircle size={13} className="animate-spin" /> Aguardando...
                </>
              ) : (
                <>
                  <SendHorizonal size={13} /> Enviar
                </>
              )}
            </Button>
          </div>

          {nearLimit && (
            <div className="flex justify-end">
              <span className={`text-[11px] tabular-nums ${overLimit ? "text-red-400" : "text-zinc-600"}`}>
                {charCount.toLocaleString("pt-BR")} / {MAX_CHARS.toLocaleString("pt-BR")}
              </span>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
