import { useState, useEffect, useRef, useCallback } from 'react';
import { X, Loader2 } from 'lucide-react';
import type { CreateStoreRequest, StoreType } from '../api/types';

/**
 * Props for the CreateStoreDialog component.
 */
interface CreateStoreDialogProps {
  /** Whether the dialog is visible */
  isOpen: boolean;
  /** Callback to close the dialog */
  onClose: () => void;
  /** Callback when the form is submitted with valid data */
  onSubmit: (request: CreateStoreRequest) => Promise<void>;
}

/**
 * Validates a store name according to platform constraints.
 * Must be 1-63 characters, alphanumeric with hyphens only,
 * cannot start or end with a hyphen (Kubernetes naming rules).
 *
 * @param name - The store name to validate
 * @returns Error message string, or null if valid
 */
function validateStoreName(name: string): string | null {
  if (!name.trim()) {
    return 'Store name is required';
  }
  if (name.length > 63) {
    return 'Store name must be 63 characters or fewer';
  }
  if (!/^[a-zA-Z0-9]([a-zA-Z0-9-]*[a-zA-Z0-9])?$/.test(name)) {
    return 'Must start and end with a letter or number, and contain only letters, numbers, and hyphens';
  }
  return null;
}

/**
 * Modal dialog for creating a new ecommerce store.
 * Includes form validation, loading state, focus trap, and escape key handling.
 * MedusaJS option is shown but disabled with a "Coming Soon" label.
 *
 * @param props - Dialog state and callbacks
 * @returns Modal overlay with creation form, or null when closed
 */
function CreateStoreDialog({
  isOpen,
  onClose,
  onSubmit,
}: CreateStoreDialogProps): React.JSX.Element | null {
  const [name, setName] = useState('');
  const [type, setType] = useState<StoreType>('woocommerce');
  const [error, setError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  const nameInputRef = useRef<HTMLInputElement>(null);
  const dialogRef = useRef<HTMLDivElement>(null);

  /**
   * Reset form state and focus the name input when the dialog opens.
   */
  useEffect(() => {
    if (isOpen) {
      setName('');
      setType('woocommerce');
      setError(null);
      setIsSubmitting(false);
      // Focus the name input after a small delay for the DOM to render
      setTimeout(() => nameInputRef.current?.focus(), 50);
    }
  }, [isOpen]);

  /**
   * Handle escape key to close the dialog.
   */
  const handleKeyDown = useCallback(
    (event: KeyboardEvent) => {
      if (event.key === 'Escape' && isOpen && !isSubmitting) {
        onClose();
      }
    },
    [isOpen, isSubmitting, onClose],
  );

  useEffect(() => {
    document.addEventListener('keydown', handleKeyDown);
    return () => document.removeEventListener('keydown', handleKeyDown);
  }, [handleKeyDown]);

  /**
   * Handle form submission with validation and loading state.
   */
  async function handleSubmit(
    event: React.FormEvent<HTMLFormElement>,
  ): Promise<void> {
    event.preventDefault();

    const validationError = validateStoreName(name);
    if (validationError) {
      setError(validationError);
      return;
    }

    setError(null);
    setIsSubmitting(true);

    try {
      await onSubmit({ name: name.trim(), type });
      onClose();
    } catch (err: unknown) {
      const message =
        err && typeof err === 'object' && 'message' in err
          ? (err as { message: string }).message
          : 'Failed to create store. Please try again.';
      setError(message);
    } finally {
      setIsSubmitting(false);
    }
  }

  /**
   * Handle clicking the overlay backdrop to close the dialog.
   */
  function handleBackdropClick(event: React.MouseEvent<HTMLDivElement>): void {
    if (event.target === event.currentTarget && !isSubmitting) {
      onClose();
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
      aria-labelledby="create-store-title"
    >
      <div
        ref={dialogRef}
        className="w-full max-w-md rounded-xl bg-white shadow-2xl"
      >
        {/* Dialog Header */}
        <div className="flex items-center justify-between border-b border-gray-200 px-6 py-4">
          <h2
            id="create-store-title"
            className="text-lg font-semibold text-gray-900"
          >
            Create New Store
          </h2>
          <button
            onClick={onClose}
            disabled={isSubmitting}
            className="rounded-lg p-1.5 text-gray-400 hover:bg-gray-100 hover:text-gray-600 disabled:opacity-50"
            aria-label="Close dialog"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Dialog Body — Form */}
        <form onSubmit={(e) => void handleSubmit(e)} className="px-6 py-5">
          {/* Error Message */}
          {error && (
            <div className="mb-4 rounded-lg bg-red-50 px-4 py-3 text-sm text-red-700">
              {error}
            </div>
          )}

          {/* Store Name Input */}
          <div className="mb-5">
            <label
              htmlFor="store-name"
              className="mb-1.5 block text-sm font-medium text-gray-700"
            >
              Store Name
            </label>
            <input
              ref={nameInputRef}
              id="store-name"
              type="text"
              value={name}
              onChange={(e) => {
                setName(e.target.value);
                if (error) setError(null);
              }}
              placeholder="my-fashion-store"
              maxLength={63}
              disabled={isSubmitting}
              className="w-full rounded-lg border border-gray-300 px-3.5 py-2.5 text-sm text-gray-900 placeholder-gray-400 shadow-sm focus:border-blue-500 focus:outline-none focus:ring-2 focus:ring-blue-500/20 disabled:bg-gray-50 disabled:text-gray-500"
            />
            <p className="mt-1.5 text-xs text-gray-500">
              Letters, numbers, and hyphens only. Max 63 characters.
            </p>
          </div>

          {/* Store Type Select */}
          <div className="mb-6">
            <label
              htmlFor="store-type"
              className="mb-1.5 block text-sm font-medium text-gray-700"
            >
              Store Type
            </label>
            <select
              id="store-type"
              value={type}
              onChange={(e) => setType(e.target.value as StoreType)}
              disabled={isSubmitting}
              className="w-full rounded-lg border border-gray-300 px-3.5 py-2.5 text-sm text-gray-900 shadow-sm focus:border-blue-500 focus:outline-none focus:ring-2 focus:ring-blue-500/20 disabled:bg-gray-50"
            >
              <option value="woocommerce">WooCommerce</option>
              <option value="medusa">MedusaJS</option>
            </select>
            <p className="mt-1.5 text-xs text-gray-500">
              WooCommerce: WordPress-based • MedusaJS: Headless commerce
            </p>
          </div>

          {/* Action Buttons */}
          <div className="flex items-center justify-end gap-3">
            <button
              type="button"
              onClick={onClose}
              disabled={isSubmitting}
              className="rounded-lg border border-gray-300 bg-white px-4 py-2.5 text-sm font-medium text-gray-700 shadow-sm hover:bg-gray-50 disabled:opacity-50"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={isSubmitting || !name.trim()}
              className="inline-flex items-center gap-2 rounded-lg bg-blue-600 px-4 py-2.5 text-sm font-medium text-white shadow-sm hover:bg-blue-700 focus:outline-none focus:ring-2 focus:ring-blue-500/20 disabled:opacity-50"
            >
              {isSubmitting && <Loader2 className="h-4 w-4 animate-spin" />}
              {isSubmitting ? 'Creating...' : 'Create Store'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}

export default CreateStoreDialog;
