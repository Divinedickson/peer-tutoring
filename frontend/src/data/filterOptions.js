export const universities = [
  { id: 'wpu', name: 'William Paterson University' },
  { id: 'rutgers', name: 'Rutgers University' },
  { id: 'montclair', name: 'Montclair State University' },
]

export const languages = [
  { value: 'en', label: 'English' },
  { value: 'es', label: 'Spanish' },
  { value: 'fr', label: 'French' },
  { value: 'zh', label: 'Mandarin Chinese' },
]

export const filterOptions = {
  availability: [
    { value: '', label: 'Any day' },
    { value: 'today', label: 'Today' },
    { value: 'tomorrow', label: 'Tomorrow' },
    { value: 'date', label: 'Choose a date' },
  ],
  timeOfDay: [
    { value: '', label: 'Any time of day' },
    { value: 'morning', label: 'Morning · Before noon' },
    { value: 'afternoon', label: 'Afternoon · Noon–5 PM' },
    { value: 'evening', label: 'Evening · After 5 PM' },
  ],
  format: [
    { value: '', label: 'Any format' },
    { value: 'One-on-one', label: 'One-on-one' },
    { value: 'Group', label: 'Group' },
  ],
  level: [
    { value: '', label: 'Any level' },
    { value: 'beginner', label: 'Beginner' },
    { value: 'intermediate', label: 'Intermediate' },
    { value: 'advanced', label: 'Advanced' },
  ],
  duration: [
    { value: '', label: 'Any duration' },
    { value: '30', label: '30 minutes' },
    { value: '45', label: '45 minutes' },
    { value: '60', label: '60 minutes' },
    { value: '90', label: '90 minutes' },
  ],
  school: [
    { value: '', label: 'Any school' },
    { value: 'my-school', label: 'My school' },
  ],
  language: [{ value: '', label: 'Any language' }, ...languages],
  minRating: [
    { value: '', label: 'Any rating' },
    { value: '4', label: '4+ stars' },
    { value: '4.5', label: '4.5+ stars' },
  ],
  year: [
    { value: '', label: 'Any year' },
    { value: 'sophomore', label: 'Sophomore' },
    { value: 'junior', label: 'Junior' },
    { value: 'senior', label: 'Senior' },
  ],
}

export const filterLabels = {
  availability: 'Availability', timeOfDay: 'Time of day', format: 'Session format',
  level: 'Learning level', duration: 'Session duration', school: 'School',
  language: 'Teaching language', minRating: 'Tutor rating', year: 'Tutor year',
}
