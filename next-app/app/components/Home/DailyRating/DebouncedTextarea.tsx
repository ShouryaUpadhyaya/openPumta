import React from 'react';
import { Textarea } from '@/components/ui/textarea';
import { useDebouncedField } from '@/hooks/useDebouncedField';

export function DebouncedTextarea({
  initialValue,
  onChange,
  placeholder,
  className,
}: {
  initialValue: string;
  onChange: (val: string) => void;
  placeholder?: string;
  className?: string;
}) {
  const field = useDebouncedField(initialValue, onChange);

  return <Textarea placeholder={placeholder} className={className} {...field} />;
}
