import { Component, type ErrorInfo, type ReactNode } from 'react';

interface Props {
  children: ReactNode;
}

interface State {
  hasError: boolean;
  message: string;
}

export class ErrorBoundary extends Component<Props, State> {
  public state: State = {
    hasError: false,
    message: '',
  };

  public static getDerivedStateFromError(error: Error): State {
    let message = error.message || 'An unexpected error occurred.';
    try {
      const parsed = JSON.parse(error.message) as { error?: string };
      if (parsed.error) message = parsed.error;
    } catch {
      // keep raw message
    }
    return { hasError: true, message };
  }

  public componentDidCatch(error: Error, errorInfo: ErrorInfo) {
    console.error('Uncaught error:', error, errorInfo);
  }

  public render() {
    if (this.state.hasError) {
      return (
        <div className="min-h-screen bg-[#13171D] text-[#ECEAE4] flex items-center justify-center p-6">
          <div className="max-w-md w-full bg-[#1B212A] border border-white/10 rounded-lg p-6 space-y-4">
            <h1 className="font-display text-2xl font-semibold text-[#ECEAE4]">
              Something went wrong
            </h1>
            <p className="text-sm text-[#9AA3B2] leading-relaxed">{this.state.message}</p>
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="px-4 py-2 rounded-md bg-[#D4A04B] hover:bg-[#E0AF5D] text-[#13171D] text-xs font-semibold cursor-pointer"
            >
              Reload App
            </button>
          </div>
        </div>
      );
    }

    return this.props.children;
  }
}
