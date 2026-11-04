export const courses = [
  { id: 'calculus-ii', name: 'Calculus II', category: 'college', artIndex: 0, popular: true },
  { id: 'python', name: 'Python programming', category: 'skills', artIndex: 1, popular: true },
  { id: 'chemistry', name: 'General Chemistry', category: 'college', artIndex: 2, popular: true },
  { id: 'physics-i', name: 'Physics I', category: 'college', artIndex: 5, popular: true },
  { id: 'academic-writing', name: 'Academic writing', category: 'college', artIndex: 0, popular: true },
  { id: 'excel', name: 'Excel & data analysis', category: 'skills', artIndex: 1, popular: false },
]

export const popularCourses = courses.filter((course) => course.popular)
