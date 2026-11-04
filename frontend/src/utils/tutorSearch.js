function normalize(text) {
  return text.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim()
}

function queryWords(query) {
  return normalize(query).split(/\s+/).filter(Boolean)
}

function includesEveryWord(text, words) {
  const normalizedText = normalize(text)
  return words.every((word) => normalizedText.includes(word))
}

export function matchesTutorQuery(tutor, course, query) {
  const searchableText = [tutor.name, tutor.role, tutor.bio, course.name, ...tutor.topics].join(' ')
  return includesEveryWord(searchableText, queryWords(query))
}

function labelRank(label, query) {
  const normalizedLabel = normalize(label)
  const normalizedQuery = normalize(query)
  if (normalizedLabel === normalizedQuery) return 0
  if (normalizedLabel.startsWith(normalizedQuery)) return 1
  return includesEveryWord(label, queryWords(query)) ? 2 : 3
}

export function getSearchSuggestions(query, courses, tutors) {
  const words = queryWords(query)
  if (words.length === 0) return []

  const coursesById = Object.fromEntries(courses.map((course) => [course.id, course]))
  const matchingTutors = tutors.filter((tutor) => matchesTutorQuery(tutor, coursesById[tutor.courseId], query))

  const courseSuggestions = courses
    .filter((course) => includesEveryWord(course.name, words)
      || matchingTutors.some((tutor) => tutor.courseId === course.id))
    .map((course) => ({
      id: `course-${course.id}`,
      type: 'course',
      label: course.name,
      courseId: course.id,
      course,
      tutorCount: tutors.filter((tutor) => tutor.courseId === course.id).length,
    }))
    .sort((a, b) => labelRank(a.label, query) - labelRank(b.label, query))
    .slice(0, 3)

  const tutorSuggestions = matchingTutors
    .map((tutor) => ({
      id: `tutor-${tutor.id}`,
      type: 'tutor',
      label: tutor.name,
      tutorId: tutor.id,
      courseId: tutor.courseId,
      course: coursesById[tutor.courseId],
      tutor,
    }))
    .sort((a, b) => labelRank(a.label, query) - labelRank(b.label, query))
    .slice(0, 3)

  const topicSuggestions = courses.flatMap((course) => {
    const courseTutors = tutors.filter((tutor) => tutor.courseId === course.id)
    const topics = [...new Set(courseTutors.flatMap((tutor) => tutor.topics))]

    return topics
      .filter((topic) => !normalize(course.name).includes(normalize(topic))
        && includesEveryWord(`${course.name} ${topic}`, words)
        && words.some((word) => normalize(topic).includes(word)))
      .map((topic) => ({
        id: `topic-${course.id}-${topic}`,
        type: 'topic',
        label: topic.charAt(0).toUpperCase() + topic.slice(1),
        topic,
        courseId: course.id,
        course,
        tutorCount: courseTutors.filter((tutor) => tutor.topics.includes(topic)).length,
      }))
  })
    .sort((a, b) => labelRank(a.label, query) - labelRank(b.label, query))
    .slice(0, 2)

  return [...courseSuggestions, ...tutorSuggestions, ...topicSuggestions]
}
