<!--START_SECTION:DOC_MD-->

# cloud-upload

### 描述

在浏览器中把文件直传到对象存储，并返回文件记录

### 关键词

upload, oss, cos, s3

### 安装

```shell
npm i --save @kne/cloud-upload
```

### 概述

在浏览器里把文件直接传到阿里云 OSS、腾讯云 COS 或 Amazon S3，并拿到已经登记好的文件记录。文件内容不经过业务服务器。

调用时传入 `File`，以及自己的 `prepare`、`complete`。`prepare` 向业务后端申请上传，`complete` 在直传结束后登记。用哪一家对象存储、走表单还是分片，都由 `prepare` 的返回值决定。

#### 主要特性

- 一次调用完成摘要计算、直传和登记
- 小文件表单提交，大文件分片。调用方不用自己分支
- 签发时锁定文件大小和类型。实际上传与声明不一致时，后端不登记
- `onProgress` 回报已上传字节和总字节
- 可指定保存目录、业务域、命名空间和语言
- 登录态留在调用方的 `prepare`、`complete` 里

#### 使用场景

- 表单、附件或图片上传后，要立刻拿到文件 id 写入业务数据
- 文件较大，由浏览器直接传到对象存储

#### 使用流程

1. 从文件选择或拖拽得到 `File`
2. 调用 `cloudUpload`，传入 `file`、`prepare`、`complete`
3. 库计算内容 MD5，把文件声明交给 `prepare`
4. `prepare` 向后端申请上传，返回票据和上传参数
5. 库把文件传到对象存储，并回调进度
6. 库把 `{ ticket }` 交给 `complete`，后端核对对象后登记
7. 函数返回 `complete` 的结果。挂到目录时带有 `folder`


### 示例

#### 示例代码

- cloudUpload
- 选择文件，申请上传后直传到 contracts/2026，并显示进度和文件记录
- _CloudUpload(@kne/current-lib_cloud-upload)[import * as _CloudUpload from "@kne/cloud-upload"]

```jsx
const { default: cloudUpload } = _CloudUpload;

const token = '<登录 token>';

const postJson = (url, body) =>
  fetch(url, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: &#96;Bearer ${token}&#96;
    },
    body: JSON.stringify(body)
  }).then(async response => {
    const data = await response.json().catch(() => ({}));
    if (!response.ok) {
      throw new Error(data.message || '上传失败');
    }
    return data;
  });

const Example = () => {
  const [percent, setPercent] = React.useState(null);
  const [record, setRecord] = React.useState(null);
  const [error, setError] = React.useState('');

  const onChange = async event => {
    const file = event.target.files && event.target.files[0];
    event.target.value = '';
    if (!file) return;
    setRecord(null);
    setError('');
    setPercent(0);
    try {
      const result = await cloudUpload({
        file,
        path: 'contracts/2026',
        prepare: body => postJson('/api/v3/static/upload-direct/prepare', body),
        complete: body => postJson('/api/v3/static/upload-direct/complete', body),
        onProgress: ({ loaded, total }) => {
          setPercent(total ? Math.round((loaded / total) * 100) : 0);
        }
      });
      setPercent(null);
      setRecord(result);
    } catch (err) {
      setPercent(null);
      setError(err.message || '上传失败');
    }
  };

  return (
    <div>
      <input type="file" onChange={onChange} />
      {percent != null ? <p>已上传 {percent}%</p> : null}
      {error ? <p>{error}</p> : null}
      {record ? (
        <div>
          <p>文件 id：{record.id}</p>
          <pre>{JSON.stringify(record, null, 2)}</pre>
        </div>
      ) : null}
    </div>
  );
};

render(<Example />);

```

### API

#### cloudUpload

默认导出。计算文件摘要，调用 `prepare` 取得上传参数，把文件直传到对象存储，再调用 `complete` 登记。返回值就是 `complete` 的返回值。

```js
import cloudUpload from '@kne/cloud-upload';

const record = await cloudUpload({
  file,
  path: 'contracts/2026',
  prepare: body => http.post('/api/v3/static/upload-direct/prepare', body),
  complete: body => http.post('/api/v3/static/upload-direct/complete', body),
  onProgress: ({ loaded, total }) => {
    console.log(loaded, total);
  }
});
```

`http` 是业务自己的请求实例，token 或 Cookie 在这里处理。`record.id` 写入业务数据。指定目录时，`record.folder` 是挂载结果。

##### 参数

| 属性 | 类型 | 默认值 | 描述 |
|------|------|-------|------|
| file | File | - | 必填。要上传的文件 |
| prepare | function | - | 必填。入参为文件声明，返回申请结果 |
| complete | function | - | 必填。入参为 `{ ticket }`，返回文件记录 |
| path | string | - | 保存目录，写入 `prepare` 入参。不传则由后端放到默认目录 |
| type | string | - | 业务域，写入 `prepare` 入参 |
| namespace | string | - | 文件分类，写入 `prepare` 入参 |
| language | string | - | 语言，写入 `prepare` 入参 |
| onProgress | function | - | 直传进度，参数为 `{ loaded, total }`，单位字节 |

未传 `file`，或 `prepare`、`complete` 不是函数时，抛出 `Error`。这两个函数抛出的错误会原样继续抛出。对象存储拒绝上传时，库抛出 `Error`。

##### prepare 入参

库先计算文件内容的 MD5（32 位小写十六进制），再调用 `prepare`。

| 字段 | 来源 |
|------|------|
| filename | `file.name`，没有名称时为 `file` |
| mimetype | `file.type` 去掉参数；没有类型时为 `application/octet-stream` |
| size | `file.size` |
| contentMd5 | 文件内容 MD5 |
| path / type / namespace / language | 仅在调用时传入后才会出现 |

##### prepare 返回值

`prepare` 要 resolve 申请接口的响应体本身，字段如下。

| 字段 | 类型 | 描述 |
|------|------|------|
| ticket | string | 一次性票据，登记时交给 `complete` |
| expiresAt | number | 过期时间，毫秒时间戳 |
| sdk | string | `oss`、`cos` 或 `s3`。库按这个值选择对应的 SDK |
| mode | string | `post` 为表单直传，`multipart` 为分片 |
| upload | object | 上传参数，字段随 `mode` 变化 |

`sdk` 不是 `oss`、`cos`、`s3` 且 `mode` 为 `multipart` 时，库不会上传，也不会调用 `complete`。

`mode` 为 `post` 时，库把 `upload.fields` 按顺序写入表单，最后追加字段名为 `file` 的文件，POST 到 `upload.url`。表单的 `Content-Type` 由浏览器生成。

`mode` 为 `multipart` 时，库使用 `upload` 中的临时凭证分片上传，分片大小为 `upload.partSize`。OSS 调用 `multipartUpload`，COS 调用 `uploadFile`，S3 调用 `@aws-sdk/lib-storage` 的 `Upload`。上传中断时库会中止本次分片任务。

##### complete 入参

直传结束后，库调用 `complete({ ticket })`。`ticket` 来自 `prepare` 的返回值。

##### 返回值

| 属性 | 类型 | 描述 |
|------|------|------|
| id | string | 文件 id |
| filename | string | 文件名 |
| hash | string | 文件内容 MD5 |
| size | number | 字节数 |
| mimetype | string | 文件类型 |
| namespace | string | 文件分类 |
| storageType | string | 存储位置。直传登记后表示文件在对象存储 |
| folder | object | 挂到目录时返回。`options.kind` 为 `file`，`options.fileId` 为文件 id |

#### 对接接口规范

`prepare`、`complete` 负责请求下面两个接口，并把成功响应体 resolve 回去。文件字节只进对象存储。

示例里的票据、签名和临时凭证都是示意值。

##### 通用约定

| 项 | 要求 |
|----|------|
| 方法 | `POST` |
| 路径 | `{前缀}/upload-direct/prepare`、`{前缀}/upload-direct/complete`。前缀由业务决定，例如 `/api/v3/static` |
| 请求体 | `prepare` 的入参，以及 `{ ticket }`。作为 JSON 原样发送 |
| 登录态 | 由业务请求实例携带 |
| 成功 | HTTP 2xx。响应体就是对象本身，直接包含 `ticket` 或 `id` |
| 失败 | HTTP 4xx 或 5xx，响应体包含 `message`。在 `prepare`、`complete` 里转成错误抛出 |

```json
{
  "message": "文件类型不允许"
}
```

##### 时序

1. 库调用 `prepare(文件声明)`，业务把它 POST 到申请接口
2. 库按 `mode` 把文件传到对象存储
3. 库调用 `complete({ ticket })`，业务把它 POST 到登记接口
4. 后端核对对象，通过后返回文件记录

##### 申请上传

`POST {前缀}/upload-direct/prepare`

按声明签发一次性上传许可。签发前拒绝超出大小、不允许的类型和扩展名。票据在 `expiresAt` 前有效，登记成功后立即失效。

###### 请求体

| 字段 | 类型 | 必填 | 描述 |
|------|------|------|------|
| filename | string | 是 | 原始文件名 |
| mimetype | string | 是 | 文件 MIME，不含参数。签发后不可更换 |
| size | number | 是 | 字节数，正整数。签发后不可更换 |
| contentMd5 | string | 是 | 文件内容 MD5，32 位小写十六进制 |
| namespace | string | 否 | 文件分类。未传时请求体不含该字段 |
| path | string | 否 | 目录。未传时登记到默认目录 |
| type | string | 否 | 业务域 |
| language | string | 否 | 语言 |

```json
{
  "filename": "合同.pdf",
  "mimetype": "application/pdf",
  "size": 204800,
  "contentMd5": "9e107d9d372bb6826bd81d3542a419d6",
  "path": "contracts/2026",
  "type": "admin-file-system"
}
```

###### 响应体

字段见上文「prepare 返回值」。对象键为内容 MD5 加原始扩展名，扩展名保留文件名中的大小写，例如 `9e107d9d372bb6826bd81d3542a419d6.pdf`。有键前缀时拼在前面。

文件不超过分片阈值时 `mode` 为 `post`。

| upload 字段 | 类型 | 描述 |
|-------------|------|------|
| url | string | 对象存储的表单地址 |
| fields | object | 策略字段，值按字符串写入表单 |

策略锁住对象键、声明的 MIME，以及覆盖该文件大小的 `content-length-range`（表单本体比文件大约多几十 KB）。OSS 与 S3 同时签入内容 MD5。`Content-MD5` 是 16 字节 MD5 的 Base64，不是 32 位十六进制字符串。COS 的表单策略不放 `Content-MD5`。

```json
{
  "ticket": "<一次性票据>",
  "expiresAt": 1735689600000,
  "sdk": "oss",
  "mode": "post",
  "upload": {
    "url": "https://example-bucket.oss-cn-hangzhou.aliyuncs.com",
    "fields": {
      "key": "9e107d9d372bb6826bd81d3542a419d6.pdf",
      "policy": "<Base64 策略>",
      "OSSAccessKeyId": "<AccessKeyId>",
      "Signature": "<签名>",
      "Content-Type": "application/pdf",
      "Content-MD5": "<16 字节 MD5 的 Base64>",
      "success_action_status": "200"
    }
  }
}
```

COS 的 `fields` 为 `key`、`policy`、`q-sign-algorithm`、`q-ak`、`q-key-time`、`q-signature`、`Content-Type`，地址形如 `https://{bucket}.cos.{region}.myqcloud.com`。S3 使用该桶的 Presigned POST，`fields` 带上 `Content-Type` 与 `Content-MD5`。

文件大于分片阈值时 `mode` 为 `multipart`。临时凭证只允许上传 `upload.key`，有效期建议 15 到 60 分钟。

| upload 字段 | 类型 | 描述 |
|-------------|------|------|
| region | string | 地域。OSS 使用 `oss-cn-hangzhou` 这种带 `oss-` 前缀的值。COS 形如 `ap-guangzhou` |
| bucket | string | 存储桶。COS 桶名带 APPID，例如 `example-1250000000` |
| key | string | 对象键 |
| partSize | number | 分片大小，字节。不小于 5MB，并小于本次文件大小 |
| mime | string | 分片使用的 Content-Type，与申请时的 `mimetype` 一致 |
| accessKeyId | string | 临时凭证 |
| accessKeySecret | string | 临时凭证 |
| securityToken | string | 临时凭证 |
| endpoint | string | 仅 S3 使用自定义地址时返回 |
| forcePathStyle | boolean | 仅 S3 使用路径风格时返回 `true` |

```json
{
  "ticket": "<一次性票据>",
  "expiresAt": 1735689600000,
  "sdk": "oss",
  "mode": "multipart",
  "upload": {
    "region": "oss-cn-hangzhou",
    "bucket": "example-bucket",
    "key": "9e107d9d372bb6826bd81d3542a419d6.pdf",
    "partSize": 8388608,
    "mime": "application/pdf",
    "accessKeyId": "<临时 AccessKeyId>",
    "accessKeySecret": "<临时 AccessKeySecret>",
    "securityToken": "<SecurityToken>"
  }
}
```

##### 完成登记

`POST {前缀}/upload-direct/complete`

###### 请求体

| 字段 | 类型 | 必填 | 描述 |
|------|------|------|------|
| ticket | string | 是 | 申请接口返回的票据 |

```json
{
  "ticket": "<一次性票据>"
}
```

用票据找回签发时的文件名、类型、大小、摘要和目录，再核对对象存储上的对象：

| 核对项 | 规则 |
|--------|------|
| 对象 | 必须已经存在。不存在时 `message` 为 `文件尚未上传完成` |
| 大小 | 与签发时的 `size` 一致 |
| Content-Type | 与签发时的 `mimetype` 一致。比较前去掉参数并转小写 |
| 表单直传的 ETag | 与内容 MD5 一致。比较前去掉引号和 `W/` 前缀，并转为小写 |
| 分片的 ETag | 末尾是 `-` 加分片数量，例如 `9e107d9d372bb6826bd81d3542a419d6-3` |

核对通过后作废票据，写入文件记录，并按 `path`、`type`、`language` 挂到目录。响应体就是 `cloudUpload` 的返回值。

```json
{
  "id": "6f1c0d8e-3a4b-4c2d-9e1f-8a7b6c5d4e3f",
  "filename": "合同.pdf",
  "hash": "9e107d9d372bb6826bd81d3542a419d6",
  "namespace": "default",
  "size": 204800,
  "encoding": "binary",
  "mimetype": "application/pdf",
  "storageType": "oss",
  "options": {},
  "folder": {
    "name": "合同.pdf",
    "type": "admin-file-system",
    "options": {
      "kind": "file",
      "fileId": "6f1c0d8e-3a4b-4c2d-9e1f-8a7b6c5d4e3f",
      "filename": "合同.pdf",
      "size": 204800,
      "mimetype": "application/pdf",
      "linked": true
    }
  }
}
```

`id` 是要保存的文件 id。`storageType` 为 `oss` 表示文件在对象存储，COS 和 S3 同样使用这个值。未挂目录时没有 `folder`。

大小、类型或 ETag 不一致时删除该对象，保留票据，返回：

```json
{
  "message": "上传内容与签发时不一致"
}
```

票据缺失、无效、过期，或登记成功后再次提交，返回 4xx，`message` 说明原因。

<!--END_SECTION:DOC_MD-->
