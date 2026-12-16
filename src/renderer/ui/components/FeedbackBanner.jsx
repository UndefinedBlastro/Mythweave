import React from 'react';
import { X } from 'lucide-react';

export default function FeedbackBanner({ error = '', notice = '', onDismissError }) {
  return (
    <>
      {error && (
        <div role="alert" className="feedback-banner error">
          <span>{error}</span>
          {onDismissError && (
            <button type="button" aria-label="Dismiss error" onClick={onDismissError}>
              <X size={13} />
            </button>
          )}
        </div>
      )}
      {notice && (
        <div role="status" className="feedback-banner notice">
          <span>{notice}</span>
        </div>
      )}
    </>
  );
}
