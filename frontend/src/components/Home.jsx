import AppLink from './AppLink.jsx'
import './Home.css'
import './StudentAccount.css'

function StudyIllustration() {
  return <svg viewBox="0 0 520 490" role="img" aria-labelledby="study-scene-title" className="home-study-scene">
    <title id="study-scene-title">Two students sharing notes and working through a course together</title>
    <rect x="18" y="14" width="484" height="450" rx="160" fill="#e9dfd1" />
    <rect x="284" y="50" width="144" height="166" rx="70" fill="#faf4e8" />
    <path d="M356 51v164M285 133h142" stroke="#dbcdbb" strokeWidth="5" />
    <path d="M66 158c-6-50 39-83 81-58 30 17 28 58 11 83" fill="#42304b" />
    <path d="M94 147c0-31 48-36 56-8l-3 39c-5 24-47 22-51-2Z" fill="#bf805f" />
    <path d="m100 185-4 28 48 6-6-34" fill="#bf805f" />
    <path d="M51 311v-70c0-46 41-48 62-37 37-14 79 13 85 45l21 61Z" fill="#7552b8" />
    <path d="m154 244 37 51 59-28 11 23-73 41c-8 5-17 1-22-5l-49-54" fill="#bf805f" />
    <path d="M328 156c-4-62 93-66 94-8l-3 51h-88Z" fill="#302c33" />
    <path d="M344 153c0-30 53-33 58 1l-2 32c-6 27-50 25-54-2Z" fill="#dfb18b" />
    <path d="m356 189-3 30 43 4-8-33" fill="#dfb18b" />
    <path d="M294 313v-65c0-37 39-48 68-34 37-12 81 12 87 49l7 55Z" fill="#e1ad55" />
    <path d="m325 256-27 48-47-28-14 24 59 35c12 5 21-1 29-11l30-43" fill="#dfb18b" />
    <path d="m237 275 12-12 21 9-9 19M248 283l-15-5-10 16 20 10" fill="#bf805f" />
    <rect x="33" y="321" width="452" height="24" rx="12" fill="#ad775a" />
    <path d="M71 345v94M446 345v94" stroke="#906348" strokeWidth="13" />
    <path d="m188 317 63-14 68 14-66 22Z" fill="#fff9ed" stroke="#69547d" strokeWidth="2" />
    <path d="m251 303 2 36m-45-19 28-7m-18 15 18-5m32-9 30 6" stroke="#b7a9ca" strokeWidth="3" />
    <path d="M82 302h48l-5 20H87Z" fill="#f9eee0" />
    <path d="M130 307c17-4 17 12-3 11" fill="none" stroke="#f9eee0" strokeWidth="5" />
    <rect x="364" y="301" width="67" height="13" rx="3" fill="#5b456c" />
    <rect x="354" y="314" width="78" height="7" rx="3" fill="#f5e3c1" />
    <path d="m61 62 4 17 16 4-16 5-4 16-5-16-16-5 16-4Z" fill="#9a7dcc" />
    <circle cx="457" cy="226" r="7" fill="#9a7dcc" />
  </svg>
}

export default function Home({ hrefForPage, onNavigate }) {
  const link = (page, label, primary = false) => <AppLink className={primary ? 'application-primary' : 'application-secondary'} href={hrefForPage(page)} onNavigate={() => onNavigate(page)}>{label}</AppLink>
  return <section className="home-page" aria-labelledby="page-title">
    <div className="home-hero">
      <div className="home-hero-copy"><span className="home-eyebrow">A little help. A lot of possibility.</span>
        <h1 id="page-title" tabIndex={-1}>Find a peer tutor <span>for your course.</span></h1>
        <p>Learn with someone who gets it. Verified university students can book free online one-on-one and group sessions with peer tutors.</p>
        <div className="home-actions">{link('register', 'Create an account', true)}{link('signin', 'Sign in')}</div>
        <p className="home-detail">University email verified. Always free to book.</p>
      </div>
      <figure className="home-editorial"><StudyIllustration /><figcaption>A fresh perspective can make all the difference.</figcaption></figure>
    </div>
    <section className="home-how" aria-labelledby="how-title"><div className="home-section-heading"><span className="home-eyebrow">From stuck to started</span><h2 id="how-title">A simpler way to study together.</h2><p>Three steps to your next learning session.</p></div>
      <ol className="home-steps">
        <li><span className="home-step-number" aria-hidden="true">01</span><h3>Verify your university email</h3><p>Sign up with an approved school email. Confirm you are a current student and at least 18.</p></li>
        <li><span className="home-step-number" aria-hidden="true">02</span><h3>Find a session by course</h3><p>Search your course name or code, then choose a tutor and a time that fits.</p></li>
        <li><span className="home-step-number" aria-hidden="true">03</span><h3>Book a spot</h3><p>Save your place for free. Find your session and meeting link in My Bookings.</p></li>
      </ol>
    </section>
    <section className="home-formats" aria-labelledby="formats-title"><div><span className="home-eyebrow">Your pace. Your way.</span><h2 id="formats-title">Room for the way you learn.</h2></div>
      <div className="home-format"><span className="home-format-mark" aria-hidden="true">1:1</span><h3>One-on-one</h3><p>Focused time with a peer tutor to work through your questions.</p></div>
      <div className="home-format"><span className="home-format-mark" aria-hidden="true">1:4</span><h3>Group tutoring</h3><p>Learn alongside up to three other students. Compare approaches and build understanding together.</p></div>
    </section>
    <section className="home-teach" aria-labelledby="teach-title"><div><span className="home-eyebrow">Turn what you know into someone else's next step</span><h2 id="teach-title">Become a Tutor</h2><p>Know a course well? Apply for each course you want to tutor with your grade and a supporting explanation. After approval, you can offer sessions for that course.</p><p className="home-detail">Keep learning, too. One account lets you do both.</p></div><div className="home-teach-action">{link('register', 'Create an account', true)}<span>Share your knowledge. Support your community.</span></div></section>
  </section>
}
