import { Component, type ReactNode } from "react";
import { Mark } from "./Mark.tsx";

/** If a page breaks, show a way back instead of a blank screen. */
export class Boundary extends Component<{ children: ReactNode }, { broken: boolean }> {
  override state = { broken: false };
  static getDerivedStateFromError() { return { broken: true }; }
  override render() {
    if (!this.state.broken) return this.props.children;
    return <main className="empty loader-full"><Mark size={48} /><p>This page stopped working. Your saved data is safe.</p><button className="btn btn-main" onClick={() => window.location.reload()}>Reload the page</button></main>;
  }
}
