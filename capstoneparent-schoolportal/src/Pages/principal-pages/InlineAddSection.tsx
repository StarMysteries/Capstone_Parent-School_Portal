import { useState } from 'react';
import { Plus } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { classesApi } from '@/lib/api/classesApi';

interface InlineAddSectionProps {
  gradeLevelId?: number;
  disabled?: boolean;
  onCreated: (sectionName: string) => Promise<void>;
}

export const InlineAddSection = ({ gradeLevelId, disabled, onCreated }: InlineAddSectionProps) => {
  const [isOpen, setIsOpen] = useState(false);
  const [name, setName] = useState('');
  const [isSaving, setIsSaving] = useState(false);

  const handleSave = async () => {
    const sectionName = name.trim().toUpperCase();
    if (!gradeLevelId || !sectionName || isSaving) return;
    setIsSaving(true);
    try {
      await classesApi.createSection({ gl_id: gradeLevelId, section_name: sectionName });
      await onCreated(sectionName);
      setName('');
      setIsOpen(false);
    } catch (error) {
      // apiFetch already shows the server message; keep the typed name for a retry.
      console.error('Failed to add section:', error);
    } finally {
      setIsSaving(false);
    }
  };

  if (!isOpen) {
    return (
      <button
        type="button"
        onClick={() => setIsOpen(true)}
        disabled={disabled || !gradeLevelId}
        className="inline-flex items-center gap-1 text-sm font-semibold text-(--button-green) hover:underline disabled:cursor-not-allowed disabled:opacity-50"
      >
        <Plus className="h-4 w-4" />
        Add Section
      </button>
    );
  }

  return (
    <div className="flex gap-2">
      <Input
        autoFocus
        aria-label="New section name"
        placeholder="New section name"
        maxLength={50}
        value={name}
        onChange={(event) => setName(event.target.value.toUpperCase())}
        onKeyDown={(event) => {
          if (event.key === 'Enter') void handleSave();
        }}
        disabled={isSaving}
        className="bg-white"
      />
      <Button
        type="button"
        onClick={() => void handleSave()}
        disabled={disabled || isSaving || !gradeLevelId || !name.trim()}
        className="bg-(--button-green) text-white hover:bg-green-700"
      >
        {isSaving ? 'Adding...' : 'Add'}
      </Button>
      <Button type="button" variant="outline" onClick={() => setIsOpen(false)} disabled={isSaving}>
        Cancel
      </Button>
    </div>
  );
};
