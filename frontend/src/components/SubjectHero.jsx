import subjectArtwork from '../assets/subjects.webp'
import './SubjectHero.css'

const pictures = [
  { art: 0, side: 'left' },
  { art: 2, side: 'left' },
  { art: 5, side: 'left' },
  { art: 1, side: 'right' },
  { art: 3, side: 'right' },
  { art: 4, side: 'right' },
]

function SubjectHero({ headingRef }) {
  return (
    <section
      className="subject-hero"
      aria-labelledby="page-title"
      style={{ '--subject-art': `url("${subjectArtwork}")` }}
    >
      <div aria-hidden="true">
        {pictures.map((picture, index) => (
          <div
            key={`${picture.side}-${picture.art}`}
            className={`subject-picture ${picture.side === 'right' ? 'subject-picture-right' : ''}`}
            style={{
              '--x': `${(picture.art % 3) * 50}%`,
              '--y': `${picture.art < 3 ? 0 : 100}%`,
              '--phase': `${-(index % 3) * 6}s`,
              '--still-top': `${[22, 50, 78][index % 3]}%`,
            }}
          />
        ))}
      </div>

      <div className="subject-hero-copy">
        <div className="hero-eyebrow">Peer tutoring</div>
        <h1 id="page-title" ref={headingRef} tabIndex={-1}>Make it make sense.<br /><em>Learn with a peer.</em></h1>
        <p>College lessons. Practical questions.<br />A little guidance goes a long way.</p>
      </div>
    </section>
  )
}

export default SubjectHero
