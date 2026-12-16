const assert = require('assert');
const { test } = require('node:test');

const loadUpload = () => {
  const exported = require('../dist/index.js');
  return exported.default || exported;
};

const helloFile = () => {
  const bytes = Uint8Array.from([104, 101, 108, 108, 111]);
  return {
    name: 'Hello.TXT',
    type: 'text/plain',
    size: 5,
    arrayBuffer: async () => bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength)
  };
};

const issuedPost = body => ({
  ticket: 'ticket-1',
  sdk: 'oss',
  mode: 'post',
  upload: {
    url: 'https://bucket.oss-cn-hangzhou.aliyuncs.com',
    fields: { key: `${body.contentMd5}.TXT`, policy: 'policy' }
  }
});

test('未传 prepare 或 complete 时拒绝', async () => {
  const cloudUpload = loadUpload();
  await assert.rejects(() => cloudUpload({ file: helloFile(), complete: async () => ({}) }), /prepare 不能为空/);
  await assert.rejects(() => cloudUpload({ file: helloFile(), prepare: async () => ({}) }), /complete 不能为空/);
});

test('prepare 收到文件声明，complete 收到 ticket', async () => {
  const cloudUpload = loadUpload();
  const file = helloFile();
  let declared = null;
  let loaded = null;
  const record = await cloudUpload({
    file,
    path: 'docs',
    loadSdk: async () => {
      loaded = 'ali-oss';
    },
    prepare: async body => {
      declared = body;
      return issuedPost(body);
    },
    complete: async body => {
      assert.strictEqual(body.ticket, 'ticket-1');
      return { id: 'record-1' };
    },
    postForm: async ({ url, fields, file: posted }) => {
      assert.strictEqual(url, 'https://bucket.oss-cn-hangzhou.aliyuncs.com');
      assert.strictEqual(fields.key, '5d41402abc4b2a76b9719d911017c592.TXT');
      assert.strictEqual(posted, file);
    }
  });
  assert.strictEqual(declared.filename, 'Hello.TXT');
  assert.strictEqual(declared.mimetype, 'text/plain');
  assert.strictEqual(declared.size, 5);
  assert.strictEqual(declared.contentMd5, '5d41402abc4b2a76b9719d911017c592');
  assert.strictEqual(declared.path, 'docs');
  assert.strictEqual(loaded, null);
  assert.deepStrictEqual(record, { id: 'record-1' });
});

test('超过阈值时调用 SDK 分片', async () => {
  const cloudUpload = loadUpload();
  const file = helloFile();
  let uploaded = null;
  let posted = false;
  const record = await cloudUpload({
    file,
    loadSdk: async () => ({
      default: class OSS {
        async multipartUpload(name, body, options) {
          uploaded = { name, body, partSize: options.partSize, mime: options.mime };
          await options.progress(1, { uploadId: 'upload-1' });
        }
      }
    }),
    prepare: async () => ({
      ticket: 'ticket-2',
      sdk: 'oss',
      mode: 'multipart',
      upload: {
        region: 'oss-cn-hangzhou',
        bucket: 'bucket',
        key: 'files/hello.TXT',
        partSize: 8 * 1024 * 1024,
        mime: 'text/plain',
        accessKeyId: 'tmp',
        accessKeySecret: 'tmp-secret',
        securityToken: 'token'
      }
    }),
    complete: async body => {
      assert.strictEqual(body.ticket, 'ticket-2');
      return { id: 'record-2' };
    },
    postForm: async () => {
      posted = true;
    }
  });
  assert.strictEqual(posted, false);
  assert.strictEqual(uploaded.name, 'files/hello.TXT');
  assert.strictEqual(uploaded.partSize, 8 * 1024 * 1024);
  assert.strictEqual(uploaded.mime, 'text/plain');
  assert.strictEqual(uploaded.body, file);
  assert.deepStrictEqual(record, { id: 'record-2' });
});

test('不支持的 sdk 不上传', async () => {
  const cloudUpload = loadUpload();
  let posted = false;
  let completed = false;
  await assert.rejects(
    () =>
      cloudUpload({
        file: helloFile(),
        prepare: async () => ({
          ticket: 'ticket-1',
          sdk: 'unknown',
          mode: 'multipart',
          upload: { key: 'files/hello.TXT', partSize: 8 * 1024 * 1024 }
        }),
        complete: async () => {
          completed = true;
        },
        postForm: async () => {
          posted = true;
        }
      }),
    /不支持的 sdk/
  );
  assert.strictEqual(posted, false);
  assert.strictEqual(completed, false);
});
