import { useId } from 'react';

/**
 * Brand / provider SVG badge icon for AI image providers (Gemini, OpenAI,
 * Together AI, fal.ai, Custom). Self-contained pure SVG so it renders offline
 * across macOS and Windows with zero external icon dependencies.
 */
export function AiProviderIcon({ provider, size = 16, className = '' }) {
  const uid = useId().replace(/:/g, '');
  const id = String(provider ?? '').toLowerCase();

  if (id === 'gemini') {
    const gradId = `gemini-grad-${uid}`;
    return (
      <svg
        width={size}
        height={size}
        viewBox="0 0 24 24"
        fill="none"
        className={className}
        aria-hidden="true"
        style={{ flexShrink: 0 }}
      >
        <defs>
          <linearGradient id={gradId} x1="3" y1="3" x2="21" y2="21" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stopColor="#4285F4" />
            <stop offset="45%" stopColor="#34A853" />
            <stop offset="75%" stopColor="#FBBC05" />
            <stop offset="100%" stopColor="#EA4335" />
          </linearGradient>
        </defs>
        <path
          d="M12 2C12.3 7.6 16.4 11.7 22 12C16.4 12.3 12.3 16.4 12 22C11.7 16.4 7.6 12.3 2 12C7.6 11.7 11.7 7.6 12 2Z"
          fill={`url(#${gradId})`}
        />
      </svg>
    );
  }

  if (id === 'openai') {
    return (
      <svg
        width={size}
        height={size}
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.7"
        strokeLinecap="round"
        strokeLinejoin="round"
        className={className}
        aria-hidden="true"
        style={{ flexShrink: 0 }}
      >
        <circle cx="12" cy="12" r="3" />
        <path d="M12 2v4M12 18v4M3.34 7l3.46 2M17.2 15l3.46 2M20.66 7l-3.46 2M6.8 15l-3.46 2" />
      </svg>
    );
  }

  if (id === 'together') {
    return (
      <svg
        width={size}
        height={size}
        viewBox="0 0 24 24"
        fill="none"
        className={className}
        aria-hidden="true"
        style={{ flexShrink: 0, color: '#2563eb' }}
      >
        <circle cx="12" cy="6" r="3" fill="currentColor" />
        <circle cx="6.5" cy="16.5" r="3" fill="currentColor" fillOpacity="0.82" />
        <circle cx="17.5" cy="16.5" r="3" fill="currentColor" fillOpacity="0.65" />
        <path d="M10.5 8.5L7.8 13.8M13.5 8.5L16.2 13.8M9.5 16.5H14.5" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
      </svg>
    );
  }

  if (id === 'fal') {
    return (
      <svg
        width={size}
        height={size}
        viewBox="0 0 24 24"
        fill="none"
        className={className}
        aria-hidden="true"
        style={{ flexShrink: 0, color: '#7c3aed' }}
      >
        <path
          d="M13 2L4.5 13.5H11.5L10.5 22L19.5 10.5H12.5L13 2Z"
          fill="currentColor"
          fillOpacity="0.18"
          stroke="currentColor"
          strokeWidth="1.7"
          strokeLinejoin="round"
        />
      </svg>
    );
  }

  // custom or fallback
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.7"
      strokeLinecap="round"
      strokeLinejoin="round"
      className={className}
      aria-hidden="true"
      style={{ flexShrink: 0 }}
    >
      <rect x="3" y="4" width="18" height="6" rx="1.5" />
      <rect x="3" y="14" width="18" height="6" rx="1.5" />
      <circle cx="7" cy="7" r="0.8" fill="currentColor" />
      <circle cx="7" cy="17" r="0.8" fill="currentColor" />
    </svg>
  );
}
