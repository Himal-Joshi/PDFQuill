import test from 'node:test';
import assert from 'node:assert/strict';
import { createPdfDocCache } from './pdfDocCache.ts';

function makeFakeDoc() {
  let destroyed = 0;
  return {
    doc: {
      numPages: 3,
      async destroy() {
        destroyed += 1;
      },
    },
    get destroyed() {
      return destroyed;
    },
  };
}

test('pdfDocCache shares one loaded document across concurrent acquires and destroys when refs hit 0', async () => {
  let loads = 0;
  const fake = makeFakeDoc();
  const cache = createPdfDocCache(async () => {
    loads += 1;
    await new Promise((r) => setTimeout(r, 10));
    return {
      promise: Promise.resolve(fake.doc),
      async destroy() {
        await fake.doc.destroy();
      },
    };
  });

  const file = new File([new Uint8Array([1, 2, 3])], 'a.pdf', { type: 'application/pdf' });
  const [d1, d2] = await Promise.all([cache.acquire(file), cache.acquire(file)]);
  assert.equal(d1, d2);
  assert.equal(loads, 1);
  assert.equal(cache.size(), 1);

  await cache.release(file);
  assert.equal(fake.destroyed, 0, 'must stay alive while second ref is held');
  assert.equal(cache.size(), 1);

  await cache.release(file);
  assert.equal(fake.destroyed, 1, 'must destroy once last ref releases');
  assert.equal(cache.size(), 0);
});

test('pdfDocCache destroys document if released while still loading', async () => {
  const fake = makeFakeDoc();
  let resolveLoad!: () => void;
  const ready = new Promise<void>((r) => {
    resolveLoad = r;
  });

  const cache = createPdfDocCache(async () => {
    await ready;
    return {
      promise: Promise.resolve(fake.doc),
      async destroy() {
        await fake.doc.destroy();
      },
    };
  });

  const file = new File([new Uint8Array([4, 5, 6])], 'b.pdf', { type: 'application/pdf' });
  const acq = cache.acquire(file);
  await cache.release(file);
  resolveLoad();
  await acq.catch(() => {});
  await new Promise((r) => setTimeout(r, 0));

  assert.equal(fake.destroyed, 1);
  assert.equal(cache.size(), 0);
});
