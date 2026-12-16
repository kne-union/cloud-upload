import SparkMD5 from 'spark-md5';

const loaders = {
  oss: () => import('ali-oss'),
  cos: () => import('cos-js-sdk-v5'),
  s3: () => import('@aws-sdk/client-s3')
};

const constructorOf = sdkModule => sdkModule.default || sdkModule;

const appendBuffer = (spark, value) => {
  if (value instanceof ArrayBuffer) {
    spark.append(value);
    return;
  }
  spark.append(value.buffer.slice(value.byteOffset, value.byteOffset + value.byteLength));
};

const hashFile = async file => {
  const spark = new SparkMD5.ArrayBuffer();
  if (typeof file.stream === 'function') {
    const reader = file.stream().getReader();
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      appendBuffer(spark, value);
    }
  } else {
    appendBuffer(spark, await file.arrayBuffer());
  }
  return spark.end();
};

const defaultPostForm = ({ url, fields, file, onProgress }) =>
  new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    const body = new FormData();
    Object.keys(fields || {}).forEach(key => {
      body.append(key, fields[key]);
    });
    body.append('file', file, file.name);
    xhr.open('POST', url);
    if (xhr.upload) {
      xhr.upload.onprogress = event => {
        if (onProgress && event.lengthComputable) {
          onProgress({ loaded: event.loaded, total: event.total });
        }
      };
    }
    xhr.onload = () => {
      if (xhr.status >= 200 && xhr.status < 300) resolve();
      else reject(new Error(`对象存储拒绝了上传 (${xhr.status})`));
    };
    xhr.onerror = () => reject(new Error('对象存储上传失败'));
    xhr.send(body);
  });

const uploadMultipart = async ({ sdk, sdkModule, file, upload, onProgress, loadStorage }) => {
  const contentType = upload.mime || file.type || 'application/octet-stream';
  if (sdk === 'oss') {
    const OSS = constructorOf(sdkModule);
    const client = new OSS({
      region: upload.region,
      accessKeyId: upload.accessKeyId,
      accessKeySecret: upload.accessKeySecret,
      stsToken: upload.securityToken,
      bucket: upload.bucket,
      secure: true
    });
    let checkpoint;
    try {
      await client.multipartUpload(upload.key, file, {
        partSize: upload.partSize,
        mime: contentType,
        progress: (percent, next) => {
          checkpoint = next || checkpoint;
          if (onProgress) {
            onProgress({ loaded: Math.round((file.size || 0) * percent), total: file.size });
          }
        }
      });
    } catch (error) {
      if (checkpoint && checkpoint.uploadId) {
        await client.abortMultipartUpload(upload.key, checkpoint.uploadId).catch(() => {});
      }
      throw error;
    }
    return;
  }
  if (sdk === 'cos') {
    const COS = constructorOf(sdkModule);
    const cos = new COS({
      SecretId: upload.accessKeyId,
      SecretKey: upload.accessKeySecret,
      SecurityToken: upload.securityToken,
      Protocol: 'https:'
    });
    let taskId;
    await new Promise((resolve, reject) => {
      cos.uploadFile(
        {
          Bucket: upload.bucket,
          Region: upload.region,
          Key: upload.key,
          Body: file,
          SliceSize: upload.partSize,
          Headers: { 'Content-Type': contentType },
          onTaskReady: id => {
            taskId = id;
          },
          onProgress: info => {
            if (onProgress) {
              onProgress({ loaded: info.loaded, total: info.total });
            }
          }
        },
        (err, data) => {
          if (!err) {
            resolve(data);
            return;
          }
          if (taskId && typeof cos.cancelTask === 'function') {
            cos.cancelTask(taskId);
          }
          reject(err);
        }
      );
    });
    return;
  }
  if (sdk === 's3') {
    const { S3Client } = sdkModule;
    const storage = await (loadStorage || (() => import('@aws-sdk/lib-storage')))();
    const Upload = storage.Upload || (storage.default && storage.default.Upload);
    const client = new S3Client({
      region: upload.region,
      endpoint: upload.endpoint || undefined,
      forcePathStyle: !!upload.forcePathStyle,
      credentials: {
        accessKeyId: upload.accessKeyId,
        secretAccessKey: upload.accessKeySecret,
        sessionToken: upload.securityToken
      }
    });
    const task = new Upload({
      client,
      params: {
        Bucket: upload.bucket,
        Key: upload.key,
        Body: file,
        ContentType: contentType
      },
      partSize: upload.partSize,
      queueSize: 4
    });
    if (onProgress) {
      task.on('httpUploadProgress', progress => {
        onProgress({ loaded: progress.loaded, total: progress.total || file.size });
      });
    }
    try {
      await task.done();
    } catch (error) {
      await task.abort().catch(() => {});
      throw error;
    }
  }
};

const cloudUpload = async ({ file, prepare, complete, path, type, namespace, language, onProgress, postForm = defaultPostForm, loadSdk, loadStorage } = {}) => {
  if (!file) {
    throw new Error('file 不能为空');
  }
  if (typeof prepare !== 'function') {
    throw new Error('prepare 不能为空');
  }
  if (typeof complete !== 'function') {
    throw new Error('complete 不能为空');
  }
  const contentMd5 = await hashFile(file);
  const payload = {
    filename: file.name || 'file',
    mimetype: (file.type || 'application/octet-stream').split(';')[0],
    size: file.size,
    contentMd5
  };
  if (namespace != null) payload.namespace = namespace;
  if (path != null) payload.path = path;
  if (type != null) payload.type = type;
  if (language != null) payload.language = language;
  const prepared = await prepare(payload);
  if (!prepared) {
    throw new Error('prepare 没有返回签发结果');
  }
  if (prepared.mode === 'multipart') {
    const loader = loadSdk || loaders[prepared.sdk];
    if (!loader) {
      throw new Error(`不支持的 sdk: ${prepared.sdk}`);
    }
    await uploadMultipart({
      sdk: prepared.sdk,
      sdkModule: await loader(),
      file,
      upload: prepared.upload,
      onProgress,
      loadStorage
    });
  } else {
    await postForm({
      url: prepared.upload.url,
      fields: prepared.upload.fields,
      file,
      onProgress
    });
  }
  return complete({ ticket: prepared.ticket });
};

export default cloudUpload;
