// Around what reads a document: the runtime loads that code at its first use. While it comes only
// what stands in here waits, not the search beside it; when it does not come, that is said here and
// the rest of the screen stays. Give it another `key` for another try.
import { Component, type ReactNode, Suspense } from 'react';
import { BlockChunkError } from '../Boundary.tsx';

export interface ReaderBoundaryProps {
  loading: ReactNode;
  /** Shown when the code could not be loaded. Any other error goes on to the boundary above. */
  failed: ReactNode;
  children: ReactNode;
}

export class ReaderBoundary extends Component<ReaderBoundaryProps, { error: unknown }> {
  override state = { error: null as unknown };
  static getDerivedStateFromError(error: unknown) {
    return { error };
  }
  override render() {
    const { error } = this.state;
    const { loading, failed, children } = this.props;
    if (error === null) return <Suspense fallback={loading}>{children}</Suspense>;
    if (error instanceof BlockChunkError) return failed;
    throw error;
  }
}
