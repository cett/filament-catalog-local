"use client";

// A form of a server action that records something on every send: the same content cannot be sent twice. The button goes off
// at the first send (a double tap on a phone), and comes back when a field changes or the answer is an error.

import { useEffect, useRef, useState, type ReactNode } from "react";

export function OnceForm({
  action,
  done = false,
  error,
  submit,
  className,
  children,
}: {
  action: (fd: FormData) => void | Promise<void>;
  /** the page is the answer of a recording: the form starts off, the answer draws it anew with the same values */
  done?: boolean;
  /** the error of the last answer: what was not recorded may be sent again */
  error: string | undefined;
  /** the text of the button */
  submit: string;
  className?: string;
  children: ReactNode;
}) {
  // the ref stops a second send that comes before the button is drawn as off
  const sent = useRef(done);
  const [off, setOff] = useState(done);
  const allow = () => {
    sent.current = false;
    setOff(false);
  };

  useEffect(() => {
    if (error === undefined) return;
    sent.current = false;
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setOff(false);
  }, [error]);

  return (
    <form
      action={action}
      className={className}
      onChange={allow}
      onSubmit={(e) => {
        if (sent.current) {
          e.preventDefault();
          return;
        }
        sent.current = true;
        setOff(true);
      }}
    >
      {children}
      <div className="flex items-end">
        <button type="submit" className="btn btn-primary w-full" disabled={off}>
          {submit}
        </button>
      </div>
    </form>
  );
}
