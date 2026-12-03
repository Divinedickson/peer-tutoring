import AppLink from './AppLink.jsx'
import './SiteFooter.css'

export default function SiteFooter({ hrefForPage, onNavigate }) {
  return <footer className="site-footer">
    <div className="site-footer-content">
      <div className="site-footer-brand"><p className="site-footer-name">StudyCircle</p><p>Learn together. Grow together.</p></div>
      <nav aria-label="Footer"><h2>Explore</h2><ul>
        <li><AppLink href={hrefForPage('home')} onNavigate={() => onNavigate('home')}>Home</AppLink></li>
        <li><AppLink href={hrefForPage('browse')} onNavigate={() => onNavigate('browse')}>Courses</AppLink></li>
      </ul></nav>
      <div className="site-footer-contact"><h2>Contact Us</h2><a href="mailto:ddicksonuwakwe@gmail.com">ddicksonuwakwe@gmail.com</a></div>
      <p className="site-footer-copyright">© {new Date().getFullYear()} StudyCircle. All rights reserved.</p>
    </div>
  </footer>
}
