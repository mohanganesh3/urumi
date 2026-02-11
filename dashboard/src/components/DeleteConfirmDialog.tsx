import { useEffect, useCallback } from 'react';
import { AlertTriangle } from 'lucide-react';

/**
 * Props for the DeleteConfirmDialog component.
 */
interface DeleteConfirmDialogProps {
  /** Whether the dialog is visible */
  isOpen: boolean;
  /** Name of the store being deleted (displayed in the warning) */
  storeName: string;
  /** Callback when the user confirms deletion */
  onConfirm: () => void;
  /** Callback when the user cancels */
  onCancel: () => void;
}

/**
 * Confirmation dialog displayed before deleting a store.
 * Shows a clear warning that deletion is permanent and destroys all resources.
 * The Delete button is styled red to emphasize the destructive nature.
 *
 * @param props - Dialog state, store name, and action callbacks
 * @returns Modal overlay with confirmation prompt, or null when closed
 */
function DeleteConfirmDialog({
  isOpen,
  storeName,
  onConfirm,
  onCancel,
}: DeleteConfirmDialogProps): React.JSX.Element | null {
  /**
   * Handle escape key to cancel the dialog.
   */
  const handleKeyDown = useCallback(
    (event: KeyboardEvent) => {
      if (event.key === 'Escape' && isOpen) {
        onCancel();
      }
    },
    [isOpen, onCancel],
  );

  useEffect(() => {
    document.addEventListener('keydown', handleKeyDown);
    return () => document.removeEventListener('keydown', handleKeyDown);
  }, [handleKeyDown]);

  /**
   * Handle clicking the overlay backdrop to cancel.
   */
  function handleBackdropClick(event: React.MouseEvent<HTMLDivElement>): void {
    if (event.target === event.currentTarget) {
      onCancel();
    }
  }

  if (!isOpen) {
    return null;
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4"
      onClick={handleBackdropClick}
      role="dialog"
      aria-modal="true"
      aria-labelledby="delete-confirm-title"
    >
      <div className="w-full max-w-sm rounded-xl bg-white shadow-2xl">
        {/* Warning Icon and Title */}
        <div className="px-6 pt-6">
          <div className="mx-auto mb-4 flex h-12 w-12 items-center justify-center rounded-full bg-red-100">
            <AlertTriangle className="h-6 w-6 text-red-600" />
          </div>
          <h3
            id="delete-confirm-title"
            className="text-center text-lg font-semibold text-gray-900"
          >
            Delete Store
          </h3>
        </div>

        {/* Warning Message */}
        <div className="px-6 py-4">
          <p className="text-center text-sm text-gray-600">
            Are you sure you want to delete{' '}
            <span className="font-semibold text-gray-900">{storeName}</span>?
          </p>
          <p className="mt-2 text-center text-sm text-gray-500">
            This will permanently delete all Kubernetes resources including the
            namespace, database, files, and configuration. This action cannot be
            undone.
          </p>
        </div>

        {/* Action Buttons */}
        <div className="flex items-center justify-end gap-3 border-t border-gray-200 px-6 py-4">
          <button
            type="button"
            onClick={onCancel}
            className="rounded-lg border border-gray-300 bg-white px-4 py-2.5 text-sm font-medium text-gray-700 shadow-sm hover:bg-gray-50"
          >
            Cancel
          </button>
          <button
            type="button"
            onClick={onConfirm}
            className="rounded-lg bg-red-600 px-4 py-2.5 text-sm font-medium text-white shadow-sm hover:bg-red-700 focus:outline-none focus:ring-2 focus:ring-red-500/20"
          >
            Delete Store
          </button>
        </div>
      </div>
    </div>
  );
}

export default DeleteConfirmDialog;
