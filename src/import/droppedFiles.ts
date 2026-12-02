/**
 * Files from a drop. A dropped folder is one directory entry; `dataTransfer.files`
 * does not list what is inside it, so the tree is read through the File System API.
 */
export async function collectDroppedFiles(dataTransfer: DataTransfer): Promise<File[]> {
  const fallback = Array.from(dataTransfer.files);
  const entries: FileSystemEntry[] = [];
  for (const item of dataTransfer.items) {
    if (item.kind !== "file") {
      continue;
    }
    const entry = item.webkitGetAsEntry?.() ?? null;
    if (entry) {
      entries.push(entry);
    }
  }
  if (entries.length === 0) {
    return fallback;
  }
  try {
    const collected: File[] = [];
    await Promise.all(entries.map((entry) => collectEntry(entry, collected)));
    return collected.length > 0 ? collected : fallback;
  } catch {
    return fallback;
  }
}

async function collectEntry(entry: FileSystemEntry, out: File[]): Promise<void> {
  if (entry.isFile) {
    const file = await readFile(entry as FileSystemFileEntry);
    out.push(file);
    return;
  }
  if (!entry.isDirectory) {
    return;
  }
  const children = await readDirectory(entry as FileSystemDirectoryEntry);
  await Promise.all(children.map((child) => collectEntry(child, out)));
}

function readFile(entry: FileSystemFileEntry): Promise<File> {
  return new Promise((resolve, reject) => {
    entry.file(resolve, reject);
  });
}

/** `readEntries` returns one batch at a time and must be called until the batch is empty. */
function readDirectory(entry: FileSystemDirectoryEntry): Promise<FileSystemEntry[]> {
  return new Promise((resolve, reject) => {
    const reader = entry.createReader();
    const all: FileSystemEntry[] = [];
    const readBatch = () => {
      reader.readEntries((batch) => {
        if (batch.length === 0) {
          resolve(all);
          return;
        }
        all.push(...batch);
        readBatch();
      }, reject);
    };
    readBatch();
  });
}
