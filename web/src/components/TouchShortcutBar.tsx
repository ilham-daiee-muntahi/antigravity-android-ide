import React from "react";

interface Props {
  ctrlSticky: boolean;
  onToggleCtrl: () => void;
  onShortcut: (combo: string) => void;
  onSendTerminal: (seq: string) => void;
}

export const TouchShortcutBar: React.FC<Props> = ({ ctrlSticky, onToggleCtrl, onShortcut, onSendTerminal }) => {
  return (
    <div className="touch-bar">
      <button className="touch-key" onClick={() => onShortcut("Esc")}>ESC</button>
      <button className={`touch-key ${ctrlSticky ? "active" : ""}`} onClick={onToggleCtrl}>CTRL</button>
      <button className="touch-key" onClick={() => onSendTerminal("\t")}>TAB</button>
      <button className="touch-key" onClick={() => onShortcut("Ctrl+P")}>^P</button>
      <button className="touch-key" onClick={() => onShortcut("Ctrl+Shift+P")}>⇧^P</button>
      <button className="touch-key" onClick={() => onShortcut("Ctrl+L")}>^L</button>
      <button className="touch-key" onClick={() => onShortcut("Ctrl+I")}>^I</button>
      <button className="touch-key" onClick={() => onShortcut("Ctrl+E")}>^E</button>
      <button className="touch-key" onClick={() => onShortcut("Ctrl+B")}>^B</button>
      <button className="touch-key" onClick={() => onShortcut("Ctrl+`")}>^`</button>
      <button className="touch-key" onClick={() => onShortcut("Ctrl+S")}>^S</button>
      <button className="touch-key" onClick={() => onSendTerminal("\x03")}>^C</button>
      <button className="touch-key" onClick={() => onSendTerminal("\x04")}>^D</button>
      <button className="touch-key" onClick={() => onSendTerminal("\x1b[A")}>↑</button>
      <button className="touch-key" onClick={() => onSendTerminal("\x1b[B")}>↓</button>
      <button className="touch-key" onClick={() => onSendTerminal("\x1b[D")}>←</button>
      <button className="touch-key" onClick={() => onSendTerminal("\x1b[C")}>→</button>
    </div>
  );
};
