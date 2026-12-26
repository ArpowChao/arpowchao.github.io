/**
 * Real photos of the ballparks, with the camera each one was taken from.
 * cam = [x, y, z (m; x to centre field, z to right field), yaw, pitch, roll (rad), focal length (photo widths)],
 * solved from known points in the photo: home plate, mound, bases, foul poles and published wall distances.
 * cy = height of the optical centre below the top edge (photo widths), given only when the photo was cropped.
 * cy = height of the optical centre below the top edge (photo widths), given only when the photo was cropped.
 * cy = height of the optical centre below the top edge (photo widths), given only when the photo was cropped.
 * cy = height of the optical centre below the top edge (photo widths), given only when the photo was cropped.
 * kind: 'pin' = ordinary photo, 'cyl' = stitched panorama. See docs/barrel-angle-model.md for sources.
 */
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  root.ParkPhotos = api;
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';
  return {
    taipeidome: { src: 'photos/taipeidome.jpg', kind: 'pin', asp: 0.6669, skyLow: 0x707175, skyHigh: 0x121312, cam: [-31.3024, 12.8464, 0.0894, 0.0381, -0.1911, -0.0074, 0.3622], author: '臺北市政府', license: 'Attribution', page: 'https://commons.wikimedia.org/wiki/File:Interior_of_Taipei_Dome_20231118_02.jpg' },
    koshien: { src: 'photos/koshien.jpg', kind: 'pin', asp: 0.4300, skyLow: 0xb2d8ed, skyHigh: 0xa1c6e6, cam: [-46.5053, 9.5919, -5.2097, 0.0520, -0.0032, -0.0030, 0.6958], author: 'DX Broadrec', license: 'CC BY-SA 3.0', page: 'https://commons.wikimedia.org/wiki/File:Hanshin_Koshien_Stadium_2007-19.jpg' },
    tokyodome: { src: 'photos/tokyodome.jpg', kind: 'pin', asp: 0.5019, cy: 0.1269, skyLow: 0xdbcbb2, skyHigh: 0x645952, cam: [-50.5439, 12.1531, -29.2755, 0.4513, 0.0123, -0.0418, 0.9372], author: 'ClarkSui', license: 'CC BY-SA 3.0', page: 'https://commons.wikimedia.org/wiki/File:TokyoDomeBehindHomePlate.JPG' },
    fenway: { src: 'photos/fenway.jpg', kind: 'pin', asp: 0.7500, skyLow: 0xa5bad4, skyHigh: 0xaacbec, cam: [-40.3290, 27.3536, 34.5709, -0.4331, -0.2043, -0.0028, 1.1413], author: 'Bernard Gagnon', license: 'CC BY-SA 3.0', page: 'https://commons.wikimedia.org/wiki/File:Fenway_Park02.jpg' },
    yankee: { src: 'photos/yankee.jpg', kind: 'cyl', asp: 0.4356, skyLow: 0xdce1eb, skyHigh: 0xb8c1da, cam: [-78.5001, 37.9125, 8.1084, -0.0708, -0.1079, -0.0290, 0.4845], author: 'cdelo9032', license: 'CC BY 2.0', page: 'https://commons.wikimedia.org/wiki/File:Yankee_Stadium_Grandstand_Level_View.jpg' },
    dodger: { src: 'photos/dodger.jpg', kind: 'pin', asp: 0.7488, skyLow: 0xb7c8d8, skyHigh: 0xb2d5f5, cam: [-62.1546, 27.3006, -2.5302, -0.0052, -0.2018, -0.0232, 0.9567], author: 'Frederick Dennstedt', license: 'CC BY-SA 2.0', page: 'https://commons.wikimedia.org/wiki/File:Dodger_Stadium.jpg' },
    oracle: { src: 'photos/oracle.jpg', kind: 'pin', asp: 0.6756, skyLow: 0x4d7097, skyHigh: 0x517eb3, cam: [-44.8372, 21.6537, -8.1829, 0.0602, -0.1598, 0.0123, 0.8286], author: 'Jon Gudorf Photography', license: 'CC BY-SA 2.0', page: 'https://commons.wikimedia.org/wiki/File:San_Francisco_-_Pac_Bell_from_upper_deck_behind_home-88_%2837575489506%29.jpg' }
  };
});
