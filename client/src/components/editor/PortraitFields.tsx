import { useLayoutEffect, useRef, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { PortfolioImageUrlSchema, type Project } from '@gitfolio/shared';
import { portraitPreviewPath, portraitService } from '../../services/portrait.service.ts';
import { useAuthStore } from '../../stores/auth.store.ts';
import { errorMessage } from '../../utils/errorParser.ts';
import { useEditorApi } from './EditorProvider.tsx';

const inputClass = 'mt-2 w-full rounded-lg border border-stone-300 bg-white px-3 py-2 text-sm disabled:opacity-50';
const buttonClass = 'min-h-10 rounded-lg border border-stone-300 px-3 text-xs font-medium focus-visible:outline focus-visible:outline-2 focus-visible:outline-lime-700 disabled:opacity-50';
const maxBytes = 5 * 1024 * 1024;

export function PortraitFields({ projectId, hero, disabled }: {
  projectId: string; hero: Project['sections'][number]; disabled: boolean;
}) {
  const store = useEditorApi();
  const ownerId = useAuthStore((state) => state.user?.id);
  const fileInput = useRef<HTMLInputElement>(null);
  const urlInput = useRef<HTMLInputElement>(null);
  const uploadButton = useRef<HTMLButtonElement>(null);
  const pending = useRef<AbortController | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const availability = useQuery({ queryKey: ['portrait-upload-availability'], queryFn: ({ signal }) => portraitService.availability(signal),
    staleTime: 60000, retry: false, enabled: !disabled });
  const { portraitAssetId, portraitAlt, portraitUrl = '' } = hero.content;
  const validUrl = PortfolioImageUrlSchema.safeParse(portraitUrl).success;
  const thumbnail = portraitAssetId ? portraitPreviewPath(projectId, portraitAssetId) : validUrl ? portraitUrl.trim() : '';
  const hasPortrait = Boolean(portraitAssetId || portraitUrl);
  const urlError = 'portrait-url-error-' + hero.id;
  const uploadEnabled = !disabled && availability.data?.portraitUploads === true;

  useLayoutEffect(() => {
    setBusy(false);
    return () => { pending.current?.abort(); pending.current = null; };
  }, [disabled]);

  function cancel() {
    pending.current?.abort();
    pending.current = null;
    setBusy(false);
    setError('');
  }

  async function upload(photo: File) {
    cancel();
    if (photo.size > maxBytes) {
      setError('Choose a photo that is 5 MB or smaller.');
      return;
    }
    const controller = new AbortController();
    pending.current = controller;
    const stillActive = () => pending.current === controller && useAuthStore.getState().user?.id === ownerId;
    setBusy(true);
    try {
      const { assetId } = await portraitService.upload(projectId, photo, controller.signal);
      if (!stillActive()) return;
      const state = store.getState();
      const current = state.document.sections.find(({ id }) => id === hero.id);
      if (state.selectedId === hero.id && current?.type === 'hero'
        && current.content.portraitAssetId === portraitAssetId && (current.content.portraitUrl ?? '') === portraitUrl) {
        state.setPortraitSource(hero.id, { kind: 'asset', assetId });
      }
    } catch (cause) {
      if (stillActive()) setError(errorMessage(cause));
    } finally {
      if (stillActive()) { pending.current = null; setBusy(false); }
    }
  }

  return <fieldset className="space-y-3 rounded-xl border border-stone-200 p-3">
    <legend className="px-1 text-xs font-semibold text-stone-600">Profile portrait</legend>
    {thumbnail && <img src={thumbnail} alt="" referrerPolicy="no-referrer"
      className="h-16 w-16 rounded-full border border-stone-200 object-cover" />}
    <input ref={fileInput} type="file" hidden disabled={!uploadEnabled} accept="image/jpeg,image/png,image/webp,.jpg,.jpeg,.png,.webp"
      onChange={(event) => {
        const photo = event.currentTarget.files?.[0];
        event.currentTarget.value = '';
        if (photo && uploadEnabled) void upload(photo);
      }} />
    <div className="flex flex-wrap gap-2">
      <button ref={uploadButton} type="button" className={buttonClass} disabled={!uploadEnabled}
        onClick={() => fileInput.current?.click()}>{hasPortrait ? 'Replace' : 'Upload photo'}</button>
      {hasPortrait && <button type="button" className={buttonClass} disabled={disabled} onClick={() => {
        cancel();
        store.getState().setPortraitSource(hero.id, { kind: 'none' });
        (uploadEnabled ? uploadButton.current : urlInput.current)?.focus();
      }}>Remove</button>}
      {busy && <button type="button" className={buttonClass} onClick={cancel}>Cancel upload</button>}
    </div>
    {busy && <p role="status" className="text-xs text-stone-600">Uploading photo…</p>}
    {error && <p role="alert" className="text-xs text-red-700">{error}</p>}
    {!disabled && <p className="text-xs leading-5 text-stone-500">
      {uploadEnabled ? 'JPG, PNG, or WebP up to 5 MB.'
        : availability.isPending ? 'Checking upload availability…' : 'Photo uploads are unavailable. You can still use an image URL.'}
    </p>}
    <label className="block text-xs font-medium text-stone-600">Portrait image URL
      <input ref={urlInput} aria-label="Portrait image URL" className={inputClass} value={portraitUrl} maxLength={2048}
        inputMode="url" disabled={disabled} aria-invalid={!validUrl} aria-describedby={validUrl ? undefined : urlError}
        onChange={(event) => {
          cancel();
          store.getState().setPortraitSource(hero.id, { kind: 'url', url: event.target.value }, hero.id + ':portraitUrl');
        }} onBlur={() => store.getState().endGroup()} />
      {!validUrl && <span id={urlError} className="mt-1 block text-red-700">Use an http:// or https:// image link.</span>}
    </label>
    <label className="block text-xs font-medium text-stone-600">Portrait description
      <input aria-label="Portrait description" className={inputClass} value={portraitAlt ?? ''} maxLength={160} disabled={disabled}
        onChange={(event) => {
          const state = store.getState();
          state.setDocument({ ...state.document, sections: state.document.sections.map((section) => section.id === hero.id
            ? { ...section, content: { ...section.content, portraitAlt: event.target.value } } : section) }, hero.id + ':portraitAlt');
        }} onBlur={() => store.getState().endGroup()} />
    </label>
    <p className="text-xs leading-5 text-stone-500">Without a photo or image URL, the portfolio shows your initials.</p>
  </fieldset>;
}
