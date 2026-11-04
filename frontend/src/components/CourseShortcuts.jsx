import { useRef } from 'react'
import './CourseShortcuts.css'

function CourseShortcuts({ courses, selectedCourseId, onSelect }) {
  const firstCourseRef = useRef(null)

  function clearSelection() {
    onSelect('')
    firstCourseRef.current?.focus()
  }

  return (
    <div className="course-shortcuts" role="group" aria-label="Popular course shortcuts">
      <span className="course-shortcuts-label">Popular courses</span>
      {courses.map((course, index) => (
        <button
          key={course.id}
          ref={index === 0 ? firstCourseRef : undefined}
          className="course-shortcut"
          type="button"
          aria-pressed={selectedCourseId === course.id}
          onClick={() => onSelect(course.id)}
        >
          {course.name}
        </button>
      ))}
      {selectedCourseId && (
        <button className="clear-course" type="button" onClick={clearSelection}>
          Clear course
        </button>
      )}
    </div>
  )
}

export default CourseShortcuts
