import React from 'react';
import Modal from './Modal.jsx';

export default function ConfirmDialog({
  open,
  eyebrow = 'CONFIRM ACTION',
  title,
  description,
  confirmLabel = 'Confirm',
  cancelLabel = 'Cancel',
  danger = false,
  icon = null,
  onConfirm,
  onCancel,
}) {
  return (
    <Modal
      open={open}
      onClose={onCancel}
      role="alertdialog"
      className="confirm-modal"
      titleId="confirm-dialog-title"
      descriptionId="confirm-dialog-description"
    >
      {icon && <div className={danger ? 'confirm-icon danger' : 'confirm-icon'}>{icon}</div>}
      <div className="eyebrow">{eyebrow}</div>
      <h2 id="confirm-dialog-title">{title}</h2>
      <p id="confirm-dialog-description">{description}</p>
      <div className="modal-actions">
        <button type="button" className="subtle-button" onClick={onCancel}>
          {cancelLabel}
        </button>
        <button type="button" className={danger ? 'danger-button' : 'primary-button'} autoFocus onClick={onConfirm}>
          {confirmLabel}
        </button>
      </div>
    </Modal>
  );
}
