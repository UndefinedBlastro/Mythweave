import React from 'react';

export default function EntityPillPicker({ entities, selectedIds, onChange, emptyText = 'No entries available.' }) {
  if (!entities.length) return <span className="muted-copy">{emptyText}</span>;

  const selectedSet = new Set(selectedIds);

  const toggle = (id) => {
    if (selectedSet.has(id)) onChange(selectedIds.filter((x) => x !== id));
    else onChange([...selectedIds, id]);
  };

  return (
    <div className="participant-picker">
      {entities.slice(0, 60).map((ent) => {
        const isSelected = selectedSet.has(ent.id);
        return (
          <button
            type="button"
            key={ent.id}
            aria-pressed={isSelected}
            className={`participant-pill ${isSelected ? 'selected' : ''}`}
            onClick={() => toggle(ent.id)}
          >
            {ent.name}
          </button>
        );
      })}
    </div>
  );
}
