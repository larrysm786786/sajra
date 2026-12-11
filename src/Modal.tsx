import type { ReactNode } from "react";
import { createPortal } from "react-dom";

export function FeatureModal({ title, subtitle, children, onClose, className }: {
  title: string;
  subtitle?: string;
  children: ReactNode;
  onClose: () => void;
  className?: string;
}) {
  return createPortal(<div className="modal-backdrop" onMouseDown={(event) => { if (event.target === event.currentTarget) onClose(); }}>
    <div className={`modal-card${className ? ` ${className}` : ""}`} role="dialog" aria-modal="true" aria-label={title}>
      <div className="modal-head">
        <div>
          <h2 className="section-title">{title}</h2>
          {subtitle ? <p className="section-subtitle">{subtitle}</p> : null}
        </div>
        <button type="button" className="close-btn popup-close-button" aria-label="Close" onClick={onClose}>{"\u00D7"}</button>
      </div>
      {children}
    </div>
  </div>, document.body);
}
