import { useNavigate } from 'react-router-dom';
import { MetaTags } from '../components/MetaTags';
import { metaPresets } from '../config/metaPresets';
import { latestNews } from '../utils/news';

// The dates have no time, so they must not move with the time zone of the device
const dateFormat = new Intl.DateTimeFormat('da-DK', { dateStyle: 'long', timeZone: 'UTC' });

export default function Nyheder() {
  const navigate = useNavigate();

  return (
    <>
      <MetaTags {...metaPresets.news} />
      <div className="clay-bg flex flex-col items-center p-4 pt-16 min-h-screen">
        <div className="w-full max-w-lg">
          <h1 className="font-heading text-3xl sm:text-4xl font-bold mb-6 text-warm-dark text-center">Nyheder</h1>
          <ul className="space-y-4 mb-6">
            {latestNews.map((item) => (
              <li key={item.id} className="clay-card p-4">
                <h2 className="font-heading text-lg font-semibold text-warm-dark break-words">{item.title}</h2>
                <p className="text-warm-dark break-words">{item.text}</p>
                <time dateTime={item.date} className="block mt-1 text-sm text-warm-mid font-medium">
                  {dateFormat.format(new Date(item.date))}
                </time>
              </li>
            ))}
          </ul>
          <button onClick={() => navigate('/')} className="clay-btn clay-btn-soft w-full py-3 text-lg min-h-[48px]">
            Tilbage til forsiden
          </button>
        </div>
      </div>
    </>
  );
}
