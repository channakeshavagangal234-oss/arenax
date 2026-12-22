import { Link } from 'react-router-dom';

const FEATURES = [
  { title: 'Book grounds and courts', body: 'Search by city, sport and indoor or outdoor. Pick a real free slot from the owner calendar.' },
  { title: 'Challenge players and teams', body: 'Send a challenge with a date, a time and a venue. The other side accepts or declines.' },
  { title: 'Supervised matches', body: 'A faculty member is assigned automatically, supervises the match and submits the official result.' },
  { title: 'Verified rankings', body: 'Rankings and win and loss records change only after a verified result.' },
];

export function Landing() {
  return (
    <div className="min-h-screen bg-gradient-to-b from-white via-pitch-50 to-white">
      <header className="mx-auto flex max-w-6xl items-center justify-between px-5 py-5">
        <span className="text-xl font-black tracking-tight text-ink">
          Arena<span className="text-pitch-600">X</span>
        </span>
        <nav className="flex items-center gap-2">
          <Link to="/login" className="btn-ghost">
            Sign in
          </Link>
          <Link to="/register" className="btn-primary">
            Create account
          </Link>
        </nav>
      </header>

      <main className="mx-auto max-w-6xl px-5 pb-20">
        <section className="grid gap-10 py-10 lg:grid-cols-2 lg:items-center">
          <div>
            <p className="chip bg-pitch-100 text-pitch-800">Community sports, one platform</p>
            <h1 className="mt-4 text-4xl font-black leading-tight tracking-tight text-ink sm:text-5xl">
              Find the ground. Book the court. Play the match.
            </h1>
            <p className="mt-4 max-w-xl text-base text-slate-600">
              ArenaX connects young players, teams, sports facilities and faculty members. Book a slot, challenge
              another player or team, play a supervised match and build a verified ranking.
            </p>
            <div className="mt-7 flex flex-wrap gap-3">
              <Link to="/register" className="btn-primary px-5 py-3">
                Join as a player
              </Link>
              <Link to="/register/organisation" className="btn-ghost px-5 py-3">
                Register a facility
              </Link>
            </div>
            <p className="mt-4 text-xs text-slate-500">
              Faculty accounts are created by an administrator or an owner. Players cannot open a faculty dashboard.
            </p>
          </div>

          <div className="grid gap-3 sm:grid-cols-2">
            {FEATURES.map((feature) => (
              <div key={feature.title} className="card p-5">
                <h2 className="text-sm font-bold text-ink">{feature.title}</h2>
                <p className="mt-2 text-sm text-slate-600">{feature.body}</p>
              </div>
            ))}
            <div className="card bg-ink p-5 text-white sm:col-span-2">
              <p className="text-sm font-semibold text-pitch-200">Sports covered</p>
              <p className="mt-2 text-sm text-slate-200">
                Cricket, football, basketball, volleyball, tennis, kabaddi, kho-kho, athletics, swimming, boxing,
                archery, badminton, chess, carrom, table tennis, squash, snooker and yoga.
              </p>
            </div>
          </div>
        </section>
      </main>

      <footer className="border-t border-slate-200 bg-white py-6">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-3 px-5 text-xs text-slate-500">
          <span>ArenaX - community sports platform</span>
          <span>Terms, privacy policy and community guidelines are inside Settings.</span>
        </div>
      </footer>
    </div>
  );
}
