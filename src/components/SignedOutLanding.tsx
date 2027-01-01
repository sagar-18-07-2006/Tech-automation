import { Loader2 } from 'lucide-react';

interface SignedOutLandingProps {
  onSignIn: () => void;
  isSigningIn: boolean;
  notice: string | null;
}

export function SignedOutLanding({ onSignIn, isSigningIn, notice }: SignedOutLandingProps) {
  return (
    <div className="min-h-screen bg-[#f8fafc] text-slate-900 flex flex-col">
      <header className="w-full max-w-6xl mx-auto px-6 sm:px-10 h-16 flex items-center justify-between gap-8 border-b border-slate-200/80">
        <span
          className="text-lg font-bold tracking-tight text-slate-900 whitespace-nowrap shrink-0"
          style={{ fontFamily: 'var(--font-display)' }}
        >
          TechScout
        </span>
        <button
          type="button"
          onClick={onSignIn}
          disabled={isSigningIn}
          className="text-sm font-medium text-blue-700 hover:text-blue-800 transition-colors whitespace-nowrap shrink-0 disabled:opacity-50"
        >
          {isSigningIn ? 'Connecting...' : 'Sign in'}
        </button>
      </header>

      <main className="flex-1 flex flex-col justify-center w-full max-w-6xl mx-auto px-6 sm:px-10 py-16 sm:py-24">
        <div className="max-w-2xl">
          <p className="text-sm font-medium text-slate-500 mb-4">
            Automated Startup Discovery &amp; Careers Monitoring
          </p>
          <h1
            className="text-4xl sm:text-5xl font-bold tracking-tight text-slate-900 leading-[1.12]"
            style={{ textWrap: 'balance' }}
          >
            Discover tech startups and track careers pages every day.
          </h1>
          <p className="mt-6 text-base sm:text-lg text-slate-600 leading-relaxed max-w-xl">
            Build a live directory of technical companies and startups with verified websites, monitor daily changes on their careers pages, download formatted Excel workbooks, and sync directly to Google Sheets with your permission.
          </p>

          <div className="mt-9 flex flex-col sm:flex-row sm:items-center gap-4">
            <button
              type="button"
              onClick={onSignIn}
              disabled={isSigningIn}
              className="gsi-material-button"
            >
              <div className="gsi-material-button-content-wrapper">
                {isSigningIn ? (
                  <Loader2 className="w-5 h-5 animate-spin text-slate-600" />
                ) : (
                  <div className="gsi-material-button-icon">
                    <svg
                      version="1.1"
                      xmlns="http://www.w3.org/2000/svg"
                      viewBox="0 0 48 48"
                      style={{ display: 'block' }}
                    >
                      <path
                        fill="#EA4335"
                        d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z"
                      />
                      <path
                        fill="#4285F4"
                        d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z"
                      />
                      <path
                        fill="#FBBC05"
                        d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z"
                      />
                      <path
                        fill="#34A853"
                        d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z"
                      />
                      <path fill="none" d="M0 0h48v48H0z" />
                    </svg>
                  </div>
                )}
                <span className="gsi-material-button-contents">
                  {isSigningIn ? 'Signing in...' : 'Sign in with Google'}
                </span>
              </div>
            </button>
            <span className="text-xs text-slate-500">
              Connects to Google Sheets to create and update your tracker spreadsheet.
            </span>
          </div>

          {notice && (
            <div
              role="alert"
              className="mt-5 px-4 py-3 rounded-lg bg-amber-50 border border-amber-200 text-sm text-amber-900 max-w-lg"
            >
              {notice}
            </div>
          )}
        </div>

        <div className="mt-16 pt-10 border-t border-slate-200 grid grid-cols-1 md:grid-cols-3 gap-8">
          <div>
            <h2 className="text-sm font-semibold text-slate-900">01. Real Web Discovery</h2>
            <p className="mt-2 text-sm text-slate-600 leading-relaxed">
              Sweep AI, developer tools, FinTech, cloud, cybersecurity, and robotics startups using live search grounding to collect verified websites and careers URLs.
            </p>
          </div>
          <div>
            <h2 className="text-sm font-semibold text-slate-900">02. Daily Careers Tracking</h2>
            <p className="mt-2 text-sm text-slate-600 leading-relaxed">
              Re-check careers pages on an automated daily schedule, fingerprint content changes, count visible roles, and record a chronological update log.
            </p>
          </div>
          <div>
            <h2 className="text-sm font-semibold text-slate-900">03. Excel &amp; Google Sheets</h2>
            <p className="mt-2 text-sm text-slate-600 leading-relaxed">
              Download multi-sheet Excel (.xlsx) files anytime, or export and sync rows straight into a live Google Sheet with confirmation before overwriting.
            </p>
          </div>
        </div>
      </main>
    </div>
  );
}
