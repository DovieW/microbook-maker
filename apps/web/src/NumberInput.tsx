import { useEffect, useState, type InputHTMLAttributes } from 'react';

type Props = Omit<InputHTMLAttributes<HTMLInputElement>, 'type' | 'value' | 'onChange'> & {
  value: number | '';
  onValueChange: (value: number) => void;
};

/** Keep incomplete keyboard input locally without staging invalid render settings. */
export function NumberInput({ value, onValueChange, onBlur, onKeyDown, ...props }: Props) {
  const [text, setText] = useState(String(value));
  useEffect(() => setText(String(value)), [value]);
  const valid = (text: string) => {
    const number = Number(text);
    return (
      text.trim() !== '' &&
      Number.isFinite(number) &&
      (props.min === undefined || number >= Number(props.min)) &&
      (props.max === undefined || number <= Number(props.max))
    );
  };
  return (
    <input
      {...props}
      type="number"
      value={text}
      onChange={(event) => {
        const next = event.target.value;
        setText(next);
        if (valid(next)) onValueChange(Number(next));
      }}
      onBlur={(event) => {
        setText(valid(text) ? String(Number(text)) : String(value));
        onBlur?.(event);
      }}
      onKeyDown={(event) => {
        if (event.key === 'Enter') event.currentTarget.blur();
        onKeyDown?.(event);
      }}
    />
  );
}
