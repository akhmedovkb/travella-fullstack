import { useEffect, useRef } from 'react';
import { ChevronLeft, ChevronRight, X } from 'lucide-react';
import { useTranslation } from 'react-i18next';

const controlClass = 'grid h-11 w-11 shrink-0 place-items-center rounded-full border border-white/30 bg-black/65 text-white hover:bg-black focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#FFAD7A]';

export default function MarketplacePhotoGallery({ image, title, index, count, onNavigate, onImageError, onClose }) {
  const { t } = useTranslation();
  const dialog = useRef(null);
  const touch = useRef(null);

  useEffect(() => {
    const element = dialog.current;
    const trigger = document.activeElement;
    const overflow = document.body.style.overflow;
    element.showModal();
    document.body.style.overflow = 'hidden';
    return () => {
      element.close();
      document.body.style.overflow = overflow;
      trigger?.focus({ preventScroll: true });
    };
  }, []);

  const closeLabel = t('public_resale.close_details');
  const multiple = count > 1;

  return (
    <dialog
      ref={dialog}
      aria-label={t('public_resale.photo_gallery')}
      className="fixed inset-0 m-auto h-[min(94dvh,64rem)] max-h-none w-[min(96vw,80rem)] max-w-none overflow-hidden rounded-2xl border border-white/20 bg-neutral-950 p-0 text-white shadow-2xl backdrop:bg-black/85"
      onCancel={(event) => {
        event.preventDefault();
        event.stopPropagation();
        onClose();
      }}
      onClick={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
      onKeyDown={(event) => {
        if (event.key === 'Escape') event.stopPropagation();
        if (!multiple || !['ArrowLeft', 'ArrowRight'].includes(event.key)) return;
        event.preventDefault();
        event.stopPropagation();
        onNavigate(event.key === 'ArrowLeft' ? -1 : 1);
      }}
    >
      <div className="flex h-full flex-col gap-2 p-3 sm:gap-3 sm:p-5">
        <header className="flex min-w-0 items-center gap-3">
          <h2 className="min-w-0 flex-1 line-clamp-2 text-sm font-bold sm:text-base">{title || t('public_resale.photo_gallery')}</h2>
          <span aria-live="polite" aria-atomic="true" className="shrink-0 text-xs tabular-nums text-[#FFEAD2]">
            {t('public_resale.photo_position', { current: index + 1, total: count })}
          </span>
          <button type="button" aria-label={closeLabel} onClick={onClose} className={controlClass} autoFocus>
            <X size={20} aria-hidden="true" />
          </button>
        </header>
        <div
          className="relative min-h-0 flex-1 rounded-xl bg-black touch-pan-y"
          onTouchStart={({ touches }) => {
            touch.current = touches.length === 1 ? touches[0] : null;
          }}
          onTouchCancel={() => { touch.current = null; }}
          onTouchEnd={({ changedTouches }) => {
            const start = touch.current;
            touch.current = null;
            if (!multiple || !start) return;
            const end = changedTouches[0];
            const dx = end.clientX - start.clientX;
            if (Math.abs(dx) > 40 && Math.abs(dx) > Math.abs(end.clientY - start.clientY)) {
              onNavigate(dx < 0 ? 1 : -1);
            }
          }}
        >
          <img key={image} src={image} alt={title || t('public_resale.photo_gallery')} onError={onImageError}
            className="absolute inset-0 h-full w-full object-contain" draggable={false} />
          {multiple && (
            <>
              <button type="button" aria-label={t('public_resale.previous_photo')} onClick={() => onNavigate(-1)}
                className={`absolute left-2 top-1/2 -translate-y-1/2 ${controlClass}`}>
                <ChevronLeft size={22} aria-hidden="true" />
              </button>
              <button type="button" aria-label={t('public_resale.next_photo')} onClick={() => onNavigate(1)}
                className={`absolute right-2 top-1/2 -translate-y-1/2 ${controlClass}`}>
                <ChevronRight size={22} aria-hidden="true" />
              </button>
            </>
          )}
        </div>
      </div>
    </dialog>
  );
}
