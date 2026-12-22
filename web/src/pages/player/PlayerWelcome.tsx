import { Link } from 'react-router-dom';
import { useAuth } from '../../lib/auth';
import { Avatar, Card, PageHeader } from '../../components/ui';

const steps = [
  { to: '/player/profile', icon: '☺', title: 'Complete your profile', hint: 'Add your city, position and photo so other players can find you.' },
  { to: '/player', icon: '★', title: 'Pick your sports', hint: 'Your sport choices filter grounds, teams, challenges and rankings.' },
  { to: '/player/grounds', icon: '⌖', title: 'Book your first ground', hint: 'Search nearby grounds and book a slot for practice or a match.' },
  { to: '/player/teams', icon: '⚑', title: 'Join or create a team', hint: 'Teams help you send challenges and track shared results.' },
  { to: '/player/challenges', icon: '⚔', title: 'Send a challenge', hint: 'Challenge a friend or another player to a supervised match.' },
  { to: '/player/friends', icon: '＋', title: 'Find friends', hint: 'Connect with players near you and build your network.' },
];

export function PlayerWelcome() {
  const { user } = useAuth();
  const firstName = (user?.fullName ?? 'Player').split(' ')[0];

  return (
    <div className="space-y-6">
      <PageHeader
        title={`Welcome to ArenaX, ${firstName}`}
        subtitle="Your account is ready. Here is a short path to your first match."
        actions={
          <Link to="/player" className="btn-primary">
            Go to home
          </Link>
        }
      />

      <Card>
        <div className="flex items-center gap-4">
          <Avatar name={user?.fullName ?? 'Player'} url={user?.avatarUrl ?? null} size={56} />
          <div>
            <p className="text-sm font-semibold text-slate-800">
              Player ID: {user?.playerId ?? '—'}
            </p>
            <p className="text-xs text-slate-500">
              Keep this ID. Other players use it to find and challenge you.
            </p>
          </div>
        </div>
      </Card>

      <section className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        {steps.map((step) => (
          <Link
            key={step.to}
            to={step.to}
            className="group rounded-2xl border border-slate-200 bg-white p-4 transition hover:border-pitch-300 hover:bg-pitch-50/40"
          >
            <div className="flex items-center gap-3">
              <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-pitch-50 text-lg text-pitch-700">
                {step.icon}
              </span>
              <h3 className="text-sm font-bold text-slate-800 group-hover:text-pitch-800">
                {step.title}
              </h3>
            </div>
            <p className="mt-2 text-xs text-slate-500">{step.hint}</p>
          </Link>
        ))}
      </section>

      <Card>
        <h2 className="text-lg font-bold">What happens next</h2>
        <ul className="mt-3 space-y-2 text-sm text-slate-600">
          <li>1. Pick at least one sport on your home page.</li>
          <li>2. Book a ground slot or accept a challenge.</li>
          <li>3. A faculty member submits the official result after the match.</li>
          <li>4. Your ranking updates once the result is verified.</li>
        </ul>
      </Card>
    </div>
  );
}