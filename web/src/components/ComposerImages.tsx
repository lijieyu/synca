import { useEffect, useState } from 'react';
import { Image as ImageIcon, X } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import './ComposerImages.css';

export function ComposerImage({ file, disabled, onRemove }: { file: File; disabled: boolean; onRemove: () => void }) {
  const { t } = useTranslation();
  const [source, setSource] = useState('');
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    const url = URL.createObjectURL(file);
    setSource(url);
    setFailed(false);
    return () => URL.revokeObjectURL(url);
  }, [file]);
  return <li className="composer-image">
    {source && !failed ? <img src={source} alt={file.name} onError={() => setFailed(true)} /> : <ImageIcon aria-label={file.name} size={22} />}
    <button type="button" disabled={disabled} onClick={onRemove} aria-label={t('storage.remove_draft_image', { name: file.name })}>
      <X size={14} aria-hidden="true" />
    </button>
  </li>;
}
