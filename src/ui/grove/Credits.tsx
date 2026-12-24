import React, { useEffect, useRef } from 'react';
import { CREDITS } from '../credits';
import { Paper } from './Carved';

/** Whose work is in the game, on a sheet of paper. */
export const Credits: React.FC<{ onBack: () => void } & Omit<React.HTMLAttributes<HTMLDivElement>, 'children'>> = ({ onBack, ...rest }) => {
  // The sheet itself takes the focus, so that the arrow keys scroll it.
  const text = useRef<HTMLDivElement>(null);
  useEffect(() => { text.current?.focus({ preventScroll: true }); }, []);
  return (
    <Paper plain {...rest} className="credits-paper" role="dialog" aria-label="Credits">
      <div ref={text} className="credits-text" tabIndex={0} role="region" aria-label="The people and work behind the game">
        <h2>Credits</h2>
        {CREDITS.map((g) => (
          <section key={g.title}>
            <h3>{g.title}</h3>
            <p>{g.from}{g.link && <> <a href={g.link.href} target="_blank" rel="noreferrer">{g.link.words}</a></>}</p>
            <dl>
              {g.credits.map((c) => <div key={c.what}><dt>{c.what}</dt><dd>{c.who}</dd></div>)}
            </dl>
          </section>
        ))}
        <p><a href={`${import.meta.env.BASE_URL}licences.txt`} target="_blank" rel="noreferrer">Licences of the software in the game</a></p>
      </div>
      <button type="button" className="paper-button" onClick={onBack}>Back</button>
    </Paper>
  );
};
