import { Component, type ReactNode } from 'react';

interface Props {
  /** shown instead once something inside has failed */
  instead: ReactNode;
  children: ReactNode;
}

/** Keeps a failure where it happened: if the map cannot be drawn, the words beside it still stand. */
export class Catch extends Component<Props, { failed: boolean }> {
  override state = { failed: false };

  static getDerivedStateFromError() {
    return { failed: true };
  }

  override render() {
    return this.state.failed ? this.props.instead : this.props.children;
  }
}
