import test from 'node:test'
import assert from 'node:assert/strict'
import { courseArtworkIndex, courseArtworkPosition } from './courseArtwork.js'

test('WPU artwork uses university and course code, with distinct programming and structures images', () => {
  const course = { university_name: 'William Paterson University', code: 'CS 101' }
  assert.equal(courseArtworkIndex(course), 1)
  assert.equal(courseArtworkIndex({ ...course, code: 'cs201' }), 4)
  assert.equal(courseArtworkIndex({ ...course, code: 'CS210' }), 3)
  assert.equal(courseArtworkIndex({ ...course, university_name: 'Another school', code: 'CS201' }), 1)
  assert.equal(courseArtworkPosition(course), '50% 20%')
})

test('later courses receive subject art or an academic fallback without changing metadata', () => {
  for (const [code, index] of [['MATH9999', 0], ['CHEM9999', 2], ['BIO9999', 2], ['PHYS9999', 5], ['NEW9999', 0]]) {
    const course = Object.freeze({ code, title: 'Server title', university: 99 })
    assert.equal(courseArtworkIndex(course), index)
    assert.equal(course.title, 'Server title')
  }
  assert.equal(courseArtworkIndex({}), 0)
})

 test('shared courses retain their curated artwork without a university name', () => {
  assert.equal(courseArtworkIndex({ university: null, code: 'CS101' }), 1)
  assert.equal(courseArtworkIndex({ university: null, code: 'CS201' }), 4)
  assert.equal(courseArtworkIndex({ university: null, code: 'CS210' }), 3)
})
