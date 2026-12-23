import { Link } from 'react-router-dom';
import { useAuth } from '../../lib/auth';
import { Avatar, Card, PageHeader } from '../../components/ui';

const steps = [
  { to: '/player/profile', icon: '☺', title: 'Complete your profile', hint: 'Add your city, playing position and photo. Other players can see them.' },
  { to: '/player/profile', icon: '★', title: 'Pick your sports', hint: 'Choose all the sports you play in My profile, with skill level, position and preferred format.' },
  { to: '/player/grounds', icon: '⌖', title: 'Book your first ground', hint: 'Find a ground by city or sport and send a booking request to the owner.' },
  { to: '/player/teams', icon: '⚑', title: 'Join or create a team', hint: 'Create a team, join one or invite players. A captain sends team challenges.' },
  { to: '/player/challenges', icon: '⚔', title: 'Send a challenge', hint: 'Send a challenge to a player or a team. The other side accepts or declines.' },
  { to: '/player/friends', icon: '＋', title: 'Find friends', hint: 'Search by name or Player ID, then send a friend request or a challenge.' },
];

export function PlayerWelcome() {
  const { user } = useAuth();
  const firstName = (user?.fullName ?? 'Player').split(' ')[0];

  return (
    <div className="space-y-6">
      <PageHeader
        title={`Welcome to ArenaX, ${firstName}`}
        subtitle="Your account is ready. Follow these steps to play your first match."
        actions={
          <Link to="/player" className="btn-primary">
            Open home page
          </Link>
        }
      />

      <Card>
        <div className="flex items-center gap-4">
          <Avatar name={user?.fullName ?? 'Player'} url={user?.avatarUrl ?? null} size={56} />
          <div className="min-w-0">
            <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">Your Player ID</p>
            <p className="mt-0.5 font-mono text-xl font-bold tracking-wide text-slate-900">
              {user?.playerId ?? '—'}
            </p>
            <p className="mt-1 text-xs text-slate-500">
              Share this ID so other players can find you and send you a challenge.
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
              <span aria-hidden className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-pitch-50 text-lg text-pitch-700">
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
        <ol className="mt-3 list-decimal space-y-2 pl-5 text-sm text-slate-600">
          <li>Pick at least one sport on your home page.</li>
          <li>Book a ground slot or accept a challenge.</li>
          <li>A faculty member submits the official result after the match.</li>
          <li>Your ranking updates once the result is verified.</li>
        </ol>
      </Card>
    </div>
  );
}
