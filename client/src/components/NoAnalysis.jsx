import { EmptyState } from './ui';

export default function NoAnalysis({ goTo }) {
  return (
    <EmptyState
      title="No analysis yet"
      action={
        <button type="button" className="btn btn--primary" onClick={() => goTo('data')}>
          Add data
        </button>
      }
    >
      Upload manifests and usage metrics, or load the demo cluster, then run an analysis.
    </EmptyState>
  );
}
