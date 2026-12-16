const { default: cloudUpload } = _CloudUpload;

const token = '<登录 token>';

const postJson = (url, body) =>
  fetch(url, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`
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
