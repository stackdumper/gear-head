import type { Luck } from './inventkit.ts';

/** Three colours that go together: the body, its second colour, and something bright. `suits`: countries where they are seen more often, as land.ts counts them. */
const LIVERIES: [a: string, b: string, c: string, suits?: number[]][] = [
  ['#e63946', '#f8f4e8', '#2b2d42'], ['#00a6a6', '#ffd166', '#153b50', [6]], ['#f4f1de', '#3d5a98', '#e07a5f'], ['#ff7b00', '#1d2a33', '#ffe066', [3, 5]], ['#5c7c94', '#3f586b', '#e8eef2', [2, 6]], ['#8aa29e', '#54736e', '#e8c547', [7]], ['#4a5a8a', '#2f3b61', '#f2b632'], ['#b08968', '#7f5539', '#f1dca7', [5, 8]],
  ['#f2e8cf', '#bc4749', '#386641', [0]], ['#cdb4db', '#6d597a', '#ffc8dd'], ['#ffb703', '#023047', '#fb8500', [3, 4]], ['#94d2bd', '#005f73', '#ee9b00', [6]], ['#2d6a4f', '#c9a227', '#9b2226', [1]], ['#9b2226', '#e9d8a6', '#3b4148', [5]], ['#1d3557', '#a8763e', '#e63946'], ['#6c584c', '#adc178', '#dda15e', [1, 7]],
  ['#3a86c8', '#f4efe3', '#ffbe0b', [6]], ['#588157', '#a3b18a', '#f2cc8f', [1, 0]], ['#a3b18a', '#588157', '#bc6c25', [8, 1]], ['#d4a373', '#a47148', '#2a9d8f', [3]], ['#e5e5e5', '#8d99ae', '#ef476f', [2, 4]], ['#84a59d', '#f28482', '#3d405b'], ['#6b7f3a', '#4a5729', '#d9c27a', [7, 1]], ['#c2a878', '#8a7350', '#c1440e', [3, 4]],
  ['#7d8597', '#4a5160', '#d9483b', [2]], ['#8d5b4c', '#5a3a31', '#e0c097', [5]], ['#5a189a', '#e0aaff', '#ffd60a'], ['#003049', '#f77f00', '#fcbf49'], ['#06a77d', '#e6fbf4', '#ff9f1c'], ['#ef476f', '#ffe9ef', '#118ab2'], ['#7bdff2', '#b2f7ef', '#f15bb5', [4, 2]], ['#606c38', '#dda15e', '#fefae0', [7, 8]], ['#264653', '#e9c46a', '#e76f51', [8]], ['#9a8c98', '#4a4e69', '#f2e9e4', [8, 2]], ['#c9184a', '#590d22', '#ffb3c1'], ['#70a288', '#d5896f', '#04395e'],
];
export const liveryFor = (luck: Luck, country: number): [string, string, string] => { const [a, b, c] = luck.weigh(LIVERIES, l => (l[3]?.includes(country) ? 3 : l[3] ? 0.5 : 1)); return [a, b, c]; };
