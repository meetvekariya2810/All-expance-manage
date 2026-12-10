import React, { useState, useEffect } from 'react';

const dataUriToBlobUrl = (dataUri) => {
  const [header, base64] = dataUri.split(',');
  const mimeMatch = header.match(/data:([^;]+)/);
  const mime = mimeMatch ? mimeMatch[1] : 'application/pdf';
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return URL.createObjectURL(new Blob([bytes], { type: mime }));
};

export default function ReceiptModal({ receiptUrl, onClose }) {
  const [pdfBlobUrl, setPdfBlobUrl] = useState(null);

  const lower = (receiptUrl || '').toLowerCase();
  const isPdf = lower.endsWith('.pdf') || lower.startsWith('data:application/pdf');
  const isDataUri = lower.startsWith('data:');

  useEffect(() => {
    let createdUrl = null;
    if (receiptUrl && isPdf && isDataUri) {
      try {
        createdUrl = dataUriToBlobUrl(receiptUrl);
        setPdfBlobUrl(createdUrl);
      } catch (e) {
        setPdfBlobUrl(null);
      }
    } else {
      setPdfBlobUrl(null);
    }
    return () => {
      if (createdUrl) URL.revokeObjectURL(createdUrl);
    };
  }, [receiptUrl, isPdf, isDataUri]);

  if (!receiptUrl) return null;

  const resolvedPdfHref = pdfBlobUrl || receiptUrl;

  return (
    <div
      className="modal fade show d-block"
      style={{ backgroundColor: 'rgba(0,0,0,0.65)', backdropFilter: 'blur(8px)', zIndex: 1080 }}
      tabIndex="-1"
    >
      <div className="modal-dialog modal-dialog-centered modal-lg">
        <div className="modal-content glass-card border-0 p-3 shadow-lg">
          <div className="modal-header border-0 pb-2">
            <h5 className="modal-title fw-bold">
              <i className="fa-solid fa-receipt me-2 text-primary"></i> Receipt Attachment
            </h5>
            <button
              type="button"
              className="btn-close"
              aria-label="Close"
              onClick={onClose}
            ></button>
          </div>
          <div className="modal-body text-center p-3">
            {isPdf ? (
              <div className="p-2 text-center">
                <div className="mb-3">
                  <iframe
                    src={resolvedPdfHref}
                    title="PDF Receipt Preview"
                    style={{ width: '100%', height: '55vh', border: '1px solid var(--border-color, #e2e8f0)', borderRadius: '10px', background: '#ffffff' }}
                  />
                </div>
                <a
                  href={resolvedPdfHref}
                  target="_blank"
                  rel="noreferrer"
                  className="btn btn-primary-custom btn-sm"
                >
                  <i className="fa-solid fa-arrow-up-right-from-square me-1"></i> Open PDF in New Tab
                </a>
              </div>
            ) : (
              <div className="text-center">
                <img
                  src={receiptUrl}
                  alt="Receipt Preview"
                  className="img-fluid rounded border shadow-sm"
                  style={{ maxHeight: '70vh', objectFit: 'contain' }}
                />
              </div>
            )}
          </div>
          <div className="modal-footer border-0 pt-2 d-flex justify-content-between">
            <a
              href={resolvedPdfHref}
              download={isPdf ? 'receipt.pdf' : 'receipt'}
              className="btn btn-secondary-custom btn-sm"
            >
              <i className="fa-solid fa-download me-1"></i> Download File
            </a>
            <button
              type="button"
              className="btn btn-secondary-custom btn-sm"
              onClick={onClose}
            >
              Close
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
