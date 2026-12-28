export interface DestroyableDoc {
  numPages: number;
  destroy?: () => Promise<void> | void;
}

export interface LoadingTaskLike<T extends DestroyableDoc> {
  promise: Promise<T>;
  destroy: () => Promise<void> | void;
}

interface CacheEntry<T extends DestroyableDoc> {
  refs: number;
  released: boolean;
  task: LoadingTaskLike<T> | null;
  doc: T | null;
  promise: Promise<T>;
}

/**
 * Ref-counted per-File PDF document cache.
 * Shares one parsed document across previews, thumbnails, and the editor, and
 * calls destroy() immediately once the last consumer releases it.
 */
export function createPdfDocCache<T extends DestroyableDoc>(
  loader: (file: File) => Promise<LoadingTaskLike<T>>,
) {
  const entries = new Map<File, CacheEntry<T>>();

  async function destroyEntry(entry: CacheEntry<T>): Promise<void> {
    const doc = entry.doc;
    const task = entry.task;
    entry.doc = null;
    entry.task = null;
    if (doc && typeof doc.destroy === 'function') {
      await Promise.resolve(doc.destroy()).catch(() => {});
    } else if (task) {
      await Promise.resolve(task.destroy()).catch(() => {});
    }
  }

  function acquire(file: File): Promise<T> {
    const existing = entries.get(file);
    if (existing && !existing.released) {
      existing.refs += 1;
      return existing.promise;
    }

    const entry: CacheEntry<T> = {
      refs: 1,
      released: false,
      task: null,
      doc: null,
      promise: Promise.resolve(null as unknown as T),
    };

    entry.promise = (async () => {
      try {
        const task = await loader(file);
        entry.task = task;
        if (entry.released) {
          await destroyEntry(entry);
          throw new DOMException('PDF document released before load completed', 'AbortError');
        }
        const doc = await task.promise;
        entry.doc = doc;
        if (entry.released) {
          await destroyEntry(entry);
          throw new DOMException('PDF document released before load completed', 'AbortError');
        }
        return doc;
      } catch (err) {
        if (entries.get(file) === entry) {
          entries.delete(file);
        }
        await destroyEntry(entry);
        throw err;
      }
    })();

    entries.set(file, entry);
    return entry.promise;
  }

  async function release(file: File): Promise<void> {
    const entry = entries.get(file);
    if (!entry) return;
    entry.refs -= 1;
    if (entry.refs <= 0) {
      entry.released = true;
      entries.delete(file);
      await destroyEntry(entry);
    }
  }

  async function releaseAll(): Promise<void> {
    const pending = Array.from(entries.values());
    entries.clear();
    await Promise.all(
      pending.map((entry) => {
        entry.released = true;
        return destroyEntry(entry);
      }),
    );
  }

  return {
    acquire,
    release,
    releaseAll,
    size: () => entries.size,
  };
}
