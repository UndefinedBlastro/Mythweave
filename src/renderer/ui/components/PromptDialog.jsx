import React, { useEffect, useState } from 'react';
import Modal from './Modal.jsx';

export default function PromptDialog({
  open,
  eyebrow = 'NEW ITEM',
  title,
  description = '',
  label,
  placeholder = '',
  initialValue = '',
  submitLabel = 'Save',
  maxLength = 180,
  onSubmit,
  onCancel,
}) {
  const [value, setValue] = useState(initialValue);

  useEffect(() => {
    if (open) setValue(initialValue);
  }, [open, initialValue]);

  const handleSubmit = (event) => {
    event.preventDefault();
    const trimmed = value.trim();
    if (!trimmed) return;
    onSubmit(trimmed);
  };

  return (
    <Modal open={open} onClose={onCancel} className="confirm-modal" titleId="prompt-dialog-title">
      <form onSubmit={handleSubmit}>
        <div className="eyebrow">{eyebrow}</div>
        <h2 id="prompt-dialog-title">{title}</h2>
        {description && <p className="modal-lead">{description}</p>}
        <label>
          {label}
          <input
            autoFocus
            required
            maxLength={maxLength}
            value={value}
            onChange={(event) => setValue(event.target.value)}
            placeholder={placeholder}
          />
        </label>
        <div className="modal-actions">
          <button type="button" className="subtle-button" onClick={onCancel}>
            Cancel
          </button>
          <button type="submit" className="primary-button" disabled={!value.trim()}>
            {submitLabel}
          </button>
        </div>
      </form>
    </Modal>
  );
}
